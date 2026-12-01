package com.xietazfit.app;

import android.Manifest;
import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.res.AssetFileDescriptor;
import android.media.AudioAttributes;
import android.media.MediaPlayer;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;

import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;

import org.json.JSONObject;

/**
 * Alarme do fim do descanso feito pelo Android: toca e vibra mesmo com a tela apagada
 * ou com o app em segundo plano. Com o app aberto na tela, quem toca é o próprio app (JS).
 *
 * Estado guardado em SharedPreferences ("rest"):
 *  endAt  horário (ms) do fim do descanso, 0 = sem descanso
 *  fired  o Android já tocou o alarme (o app não deve tocar de novo ao voltar)
 *  seq    sobe a cada mudança feita fora do app (alarme tocou, +30s ou Pular na notificação)
 */
final class RestAlarm {
    static final String CH_TIMER = "descanso_contagem";
    static final String CH_DONE = "descanso_fim";
    static final int NOTIF_TIMER = 41;
    static final int NOTIF_DONE = 42;
    static final String ACTION_FIRE = "com.xietazfit.app.REST_FIRE";
    static final String ACTION_PLUS = "com.xietazfit.app.REST_PLUS30";
    static final String ACTION_SKIP = "com.xietazfit.app.REST_SKIP";

    /** true enquanto o app está aberto na tela (o JS cuida do som). */
    static volatile boolean appInForeground = false;

    private RestAlarm() {}

    private static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("rest", Context.MODE_PRIVATE);
    }

    static synchronized int schedule(Context c, long endAt, String label, boolean sound) {
        SharedPreferences p = prefs(c);
        p.edit().putLong("endAt", endAt).putBoolean("fired", false)
                .putString("label", label == null ? "" : label).putBoolean("sound", sound).apply();
        setAlarm(c, endAt);
        return p.getInt("seq", 0);
    }

    static synchronized int cancel(Context c) {
        SharedPreferences p = prefs(c);
        p.edit().putLong("endAt", 0).putBoolean("fired", false).apply();
        cancelAlarm(c);
        cancelNotifications(c);
        return p.getInt("seq", 0);
    }

    static synchronized String stateJson(Context c) {
        SharedPreferences p = prefs(c);
        try {
            return new JSONObject().put("endAt", p.getLong("endAt", 0))
                    .put("fired", p.getBoolean("fired", false))
                    .put("seq", p.getInt("seq", 0)).toString();
        } catch (Exception e) {
            return "{}";
        }
    }

    private static void bump(SharedPreferences.Editor e, SharedPreferences p) {
        e.putInt("seq", p.getInt("seq", 0) + 1);
    }

    // ---------- Alarme ----------
    private static PendingIntent firePI(Context c) {
        Intent i = new Intent(c, RestReceiver.class).setAction(ACTION_FIRE);
        return PendingIntent.getBroadcast(c, 1, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static PendingIntent openAppPI(Context c) {
        Intent i = new Intent(c, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(c, 2, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    static boolean canExact(Context c) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        return am != null && (Build.VERSION.SDK_INT < 31 || am.canScheduleExactAlarms());
    }

    private static void setAlarm(Context c, long endAt) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;
        PendingIntent pi = firePI(c);
        try {
            if (canExact(c)) {
                // "Despertador": o mais confiável contra economia de bateria e modo soneca
                am.setAlarmClock(new AlarmManager.AlarmClockInfo(endAt, openAppPI(c)), pi);
            } else {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, endAt, pi);
            }
        } catch (SecurityException e) {
            am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, endAt, pi);
        }
    }

    private static void cancelAlarm(Context c) {
        AlarmManager am = (AlarmManager) c.getSystemService(Context.ALARM_SERVICE);
        if (am != null) am.cancel(firePI(c));
    }

    // ---------- Ações vindas do Android ----------
    static synchronized void onFire(Context c, Runnable done) {
        SharedPreferences p = prefs(c);
        long endAt = p.getLong("endAt", 0);
        long now = System.currentTimeMillis();
        // Descanso cancelado, ou alarme muito atrasado (ex.: celular desligado): ignora
        if (endAt == 0 || now - endAt > 10 * 60_000L || appInForeground) { done.run(); return; }
        SharedPreferences.Editor e = p.edit().putBoolean("fired", true);
        bump(e, p);
        e.apply();
        NotificationManagerCompat.from(c).cancel(NOTIF_TIMER);
        notifyDone(c, p.getString("label", ""));
        vibrate(c);
        if (p.getBoolean("sound", true)) playSound(c, done); else done.run();
    }

    static synchronized void plus30(Context c) {
        SharedPreferences p = prefs(c);
        long endAt = Math.max(p.getLong("endAt", 0), System.currentTimeMillis()) + 30_000L;
        SharedPreferences.Editor e = p.edit().putLong("endAt", endAt).putBoolean("fired", false);
        bump(e, p);
        e.apply();
        setAlarm(c, endAt);
        showCountdown(c);
    }

    static synchronized void skip(Context c) {
        SharedPreferences p = prefs(c);
        SharedPreferences.Editor e = p.edit().putLong("endAt", 0).putBoolean("fired", false);
        bump(e, p);
        e.apply();
        cancelAlarm(c);
        cancelNotifications(c);
    }

    // ---------- Notificações ----------
    static void ensureChannels(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        NotificationManager nm = c.getSystemService(NotificationManager.class);
        if (nm == null) return;
        NotificationChannel t = new NotificationChannel(CH_TIMER, "Contagem do descanso", NotificationManager.IMPORTANCE_LOW);
        t.setDescription("Mostra o tempo de descanso restante quando o app está fechado.");
        t.setShowBadge(false);
        nm.createNotificationChannel(t);
        NotificationChannel d = new NotificationChannel(CH_DONE, "Fim do descanso", NotificationManager.IMPORTANCE_HIGH);
        d.setDescription("Avisa que o descanso acabou. O som e a vibração são do próprio app.");
        d.setSound(null, null);       // o som toca à parte, no volume de alarme
        d.enableVibration(false);     // a vibração também
        nm.createNotificationChannel(d);
    }

    private static boolean canNotify(Context c) {
        if (Build.VERSION.SDK_INT >= 33 && c.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) return false;
        return NotificationManagerCompat.from(c).areNotificationsEnabled();
    }

    private static PendingIntent actionPI(Context c, String action, int code) {
        Intent i = new Intent(c, RestReceiver.class).setAction(action);
        return PendingIntent.getBroadcast(c, code, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    /** Notificação fixa com contagem regressiva (só com o app fora da tela). */
    static synchronized void showCountdown(Context c) {
        SharedPreferences p = prefs(c);
        long endAt = p.getLong("endAt", 0);
        if (endAt <= System.currentTimeMillis() || p.getBoolean("fired", false) || !canNotify(c)) return;
        ensureChannels(c);
        String label = p.getString("label", "");
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, CH_TIMER)
                .setSmallIcon(R.drawable.ic_stat_timer)
                .setContentTitle("Descanso")
                .setContentText(label.isEmpty() ? "Toque para voltar ao treino" : label)
                .setWhen(endAt)
                .setShowWhen(true)
                .setUsesChronometer(true)
                .setChronometerCountDown(true)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setSilent(true)
                .setCategory(NotificationCompat.CATEGORY_STOPWATCH)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setContentIntent(openAppPI(c))
                .addAction(0, "+30s", actionPI(c, ACTION_PLUS, 3))
                .addAction(0, "Pular", actionPI(c, ACTION_SKIP, 4));
        try { NotificationManagerCompat.from(c).notify(NOTIF_TIMER, b.build()); } catch (SecurityException ignored) {}
    }

    private static void notifyDone(Context c, String label) {
        if (!canNotify(c)) return;
        ensureChannels(c);
        NotificationCompat.Builder b = new NotificationCompat.Builder(c, CH_DONE)
                .setSmallIcon(R.drawable.ic_stat_timer)
                .setContentTitle("Descanso acabou! Próxima série.")
                .setContentText(label == null || label.isEmpty() ? "Toque para voltar ao treino" : label)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setCategory(NotificationCompat.CATEGORY_ALARM)
                .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
                .setSilent(true)
                .setAutoCancel(true)
                .setTimeoutAfter(5 * 60_000L)
                .setContentIntent(openAppPI(c));
        try { NotificationManagerCompat.from(c).notify(NOTIF_DONE, b.build()); } catch (SecurityException ignored) {}
    }

    static void cancelNotifications(Context c) {
        NotificationManagerCompat nm = NotificationManagerCompat.from(c);
        nm.cancel(NOTIF_TIMER);
        nm.cancel(NOTIF_DONE);
    }

    // ---------- Som e vibração ----------
    private static final AudioAttributes ALARM_AUDIO = new AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_ALARM)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build();

    @SuppressWarnings("deprecation")
    private static void vibrate(Context c) {
        Vibrator v = (Vibrator) c.getSystemService(Context.VIBRATOR_SERVICE);
        if (v == null || !v.hasVibrator()) return;
        long[] pattern = {0, 350, 150, 350, 150, 350};
        if (Build.VERSION.SDK_INT >= 26) v.vibrate(VibrationEffect.createWaveform(pattern, -1), ALARM_AUDIO);
        else v.vibrate(pattern, -1);
    }

    /** Toca o som no volume de ALARME (toca mesmo com o celular no modo vibrar). */
    private static void playSound(Context c, Runnable done) {
        final Handler h = new Handler(Looper.getMainLooper());
        final boolean[] finished = {false};
        final Runnable finish = () -> { if (!finished[0]) { finished[0] = true; done.run(); } };
        try {
            MediaPlayer mp = new MediaPlayer();
            mp.setAudioAttributes(ALARM_AUDIO);
            try (AssetFileDescriptor afd = c.getResources().openRawResourceFd(R.raw.descanso)) {
                mp.setDataSource(afd.getFileDescriptor(), afd.getStartOffset(), afd.getLength());
            }
            mp.setOnCompletionListener(m -> { m.release(); finish.run(); });
            mp.setOnErrorListener((m, what, extra) -> { m.release(); finish.run(); return true; });
            mp.prepare();
            mp.start();
            h.postDelayed(finish, 6000); // garantia: nunca segura o receptor por muito tempo
        } catch (Exception e) {
            finish.run();
        }
    }
}
