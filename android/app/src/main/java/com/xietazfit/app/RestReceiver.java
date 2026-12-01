package com.xietazfit.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

/** Recebe o alarme do fim do descanso e os botões "+30s" / "Pular" da notificação. */
public class RestReceiver extends BroadcastReceiver {
    @Override
    public void onReceive(Context context, Intent intent) {
        String action = intent == null ? null : intent.getAction();
        if (action == null) return;
        Context c = context.getApplicationContext();
        switch (action) {
            case RestAlarm.ACTION_FIRE: {
                final PendingResult pending = goAsync();
                RestAlarm.onFire(c, pending::finish);
                break;
            }
            case RestAlarm.ACTION_PLUS:
                RestAlarm.plus30(c);
                break;
            case RestAlarm.ACTION_SKIP:
                RestAlarm.skip(c);
                break;
            default:
                break;
        }
    }
}
