package com.xietazfit.app;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * Atualização do app web sem precisar de APK novo.
 *
 * Com internet, compara o número em sw.js do GitHub Pages (musgo-fit-vN) com a versão em uso.
 * Se houver versão nova, baixa o index.html, confere se ele está inteiro e guarda em
 * files/web/current/. O app continua sendo servido pelo mesmo endereço interno
 * (appassets.androidplatform.net), então os dados não mudam de lugar.
 *
 * Java puro (sem Android) para poder ser testado no computador.
 */
public final class WebUpdater {
    public static final String BASE_URL = "https://guilhermeanchieta77-web.github.io/App-de-calorias/";
    // Chave de armazenamento do app: se sumir do arquivo baixado, a versão é recusada (evita perder dados)
    static final String STORAGE_KEY = "musgo_fit_pro_v3";
    static final String BRIDGE_TAG = "<script src=\"android-bridge.js\" charset=\"utf-8\"></script>";
    private static final int MAX_BYTES = 8 * 1024 * 1024;

    private final File dir;
    private final String base;

    public WebUpdater(File dir, String base) {
        this.dir = dir;
        this.base = base.endsWith("/") ? base : base + "/";
    }

    public File indexFile() { return new File(new File(dir, "current"), "index.html"); }

    /** Versão baixada pronta para uso (0 = nenhuma). */
    public int installedVersion() {
        if (!indexFile().isFile()) return 0;
        return readInt(new File(dir, "version.txt"));
    }

    /** Versão que falhou ao abrir (não é baixada de novo). */
    public int badVersion() { return readInt(new File(dir, "bad.txt")); }

    public void markBad(int version) {
        writeText(new File(dir, "bad.txt"), String.valueOf(version));
        clear();
    }

    /** Apaga a versão baixada (o app volta para a que veio no APK). */
    public void clear() {
        deleteTree(new File(dir, "current"));
        deleteTree(new File(dir, "new"));
        new File(dir, "version.txt").delete();
    }

    static int parseSwVersion(String sw) {
        Matcher m = Pattern.compile("musgo-fit-v(\\d+)").matcher(sw == null ? "" : sw);
        return m.find() ? Integer.parseInt(m.group(1)) : 0;
    }

    static int parseLabelVersion(String html) {
        Matcher m = Pattern.compile("Versão do app: <strong>(\\d+)</strong>").matcher(html == null ? "" : html);
        return m.find() ? Integer.parseInt(m.group(1)) : 0;
    }

    /** Põe a ponte com o Android logo depois do <meta charset>, igual ao build do APK. */
    static String injectBridge(String html) {
        if (html.contains("android-bridge.js")) return html;
        Matcher m = Pattern.compile("<meta charset[^>]*>").matcher(html);
        if (!m.find()) return null;
        return html.substring(0, m.end()) + "\n  " + BRIDGE_TAG + html.substring(m.end());
    }

    /** Motivo da recusa, ou null se o arquivo parece completo e é da versão esperada. */
    static String validate(String html, int expected) {
        if (html == null || html.length() < 100_000) return "arquivo pequeno demais";
        if (!html.contains("</html>")) return "arquivo cortado";
        if (!html.contains(STORAGE_KEY)) return "chave de armazenamento ausente";
        int label = parseLabelVersion(html);
        if (label != expected) return "rótulo da versão " + label + " diferente de " + expected;
        return null;
    }

    /**
     * Confere o site e baixa a versão nova, se houver.
     * @param activeVersion versão em uso agora (a maior entre a do APK e a baixada)
     * @return a versão baixada, ou 0 se não havia nada novo
     */
    public int checkAndDownload(int activeVersion) throws IOException {
        long t = System.currentTimeMillis();
        int remote = parseSwVersion(get(base + "sw.js?t=" + t));
        if (remote <= 0) throw new IOException("sw.js sem número de versão");
        if (remote <= activeVersion || remote <= installedVersion() || remote == badVersion()) return 0;

        String html = get(base + "index.html?t=" + t);
        String why = validate(html, remote);
        if (why != null) throw new IOException("versão " + remote + " recusada: " + why);
        String withBridge = injectBridge(html);
        if (withBridge == null) throw new IOException("versão " + remote + " recusada: sem <meta charset>");

        // Grava em "new" e só depois troca, para nunca ficar com um arquivo pela metade
        File fresh = new File(dir, "new");
        deleteTree(fresh);
        if (!fresh.mkdirs() && !fresh.isDirectory()) throw new IOException("não foi possível criar " + fresh);
        try (FileOutputStream out = new FileOutputStream(new File(fresh, "index.html"))) {
            out.write(withBridge.getBytes(StandardCharsets.UTF_8));
        }
        new File(dir, "version.txt").delete();
        File current = new File(dir, "current");
        deleteTree(current);
        if (!fresh.renameTo(current)) throw new IOException("não foi possível trocar a versão");
        writeText(new File(dir, "version.txt"), String.valueOf(remote));
        return remote;
    }

    String get(String url) throws IOException {
        HttpURLConnection c = (HttpURLConnection) new URL(url).openConnection();
        c.setConnectTimeout(10_000);
        c.setReadTimeout(20_000);
        c.setUseCaches(false);
        c.setInstanceFollowRedirects(true);
        c.setRequestProperty("Cache-Control", "no-cache");
        try {
            int code = c.getResponseCode();
            if (code != 200) throw new IOException("HTTP " + code + " em " + url);
            try (InputStream in = c.getInputStream()) {
                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] buf = new byte[16384];
                int n;
                while ((n = in.read(buf)) > 0) {
                    out.write(buf, 0, n);
                    if (out.size() > MAX_BYTES) throw new IOException("arquivo grande demais");
                }
                return new String(out.toByteArray(), StandardCharsets.UTF_8);
            }
        } finally {
            c.disconnect();
        }
    }

    private static int readInt(File f) {
        try (FileInputStream in = new FileInputStream(f)) {
            byte[] b = new byte[32];
            int n = in.read(b);
            return n > 0 ? Integer.parseInt(new String(b, 0, n, StandardCharsets.UTF_8).trim()) : 0;
        } catch (Exception e) {
            return 0;
        }
    }

    private static void writeText(File f, String text) {
        try {
            File parent = f.getParentFile();
            if (parent != null) parent.mkdirs();
            try (FileOutputStream out = new FileOutputStream(f)) { out.write(text.getBytes(StandardCharsets.UTF_8)); }
        } catch (IOException ignored) {}
    }

    private static void deleteTree(File f) {
        File[] kids = f.listFiles();
        if (kids != null) for (File k : kids) deleteTree(k);
        f.delete();
    }
}
