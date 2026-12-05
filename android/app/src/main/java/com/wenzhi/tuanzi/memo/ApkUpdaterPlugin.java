package com.wenzhi.tuanzi.memo;

import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.provider.Settings;
import androidx.core.content.FileProvider;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.BufferedInputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;

@CapacitorPlugin(name = "ApkUpdater")
public class ApkUpdaterPlugin extends Plugin {

    private static final ExecutorService EXECUTOR = Executors.newSingleThreadExecutor();
    private volatile boolean isDownloading = false;

    private File getTargetApkFile(String fileName) {
        File dir = new File(getContext().getFilesDir(), "updates");
        if (!dir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
        }
        String safeName = (fileName == null || fileName.trim().isEmpty())
            ? "laodiudiu-update.apk"
            : fileName.replaceAll("[^a-zA-Z0-9._-]", "_");
        return new File(dir, safeName);
    }

    @PluginMethod
    public void downloadAndInstall(PluginCall call) {
        String downloadUrl = call.getString("url");
        String fileName = call.getString("fileName", "laodiudiu-update.apk");

        if (downloadUrl == null || downloadUrl.trim().isEmpty()) {
            call.reject("缺少安装包下载地址");
            return;
        }
        if (isDownloading) {
            call.reject("正在下载安装包，请稍候");
            return;
        }

        isDownloading = true;
        EXECUTOR.execute(() -> {
            HttpURLConnection conn = null;
            try {
                String currentUrl = downloadUrl.trim();
                int redirects = 0;
                while (redirects < 6) {
                    URL url = new URL(currentUrl);
                    conn = (HttpURLConnection) url.openConnection();
                    conn.setInstanceFollowRedirects(false);
                    conn.setConnectTimeout(15000);
                    conn.setReadTimeout(30000);
                    conn.setRequestProperty("User-Agent", "LaodiudiuMemo-Android/1.0");
                    conn.connect();

                    int code = conn.getResponseCode();
                    if (code == HttpURLConnection.HTTP_MOVED_PERM
                        || code == HttpURLConnection.HTTP_MOVED_TEMP
                        || code == HttpURLConnection.HTTP_SEE_OTHER
                        || code == 307
                        || code == 308) {
                        String loc = conn.getHeaderField("Location");
                        conn.disconnect();
                        if (loc == null || loc.isEmpty()) {
                            throw new Exception("重定向地址为空");
                        }
                        currentUrl = new URL(url, loc).toString();
                        redirects++;
                        continue;
                    }
                    if (code < 200 || code >= 300) {
                        throw new Exception("下载失败 (HTTP " + code + ")");
                    }
                    break;
                }

                if (conn == null) {
                    throw new Exception("无法建立网络连接");
                }

                long totalBytes = conn.getContentLengthLong();
                File targetFile = getTargetApkFile(fileName);
                File partFile = new File(targetFile.getAbsolutePath() + ".part");
                if (partFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    partFile.delete();
                }

                try (InputStream in = new BufferedInputStream(conn.getInputStream());
                     FileOutputStream out = new FileOutputStream(partFile)) {
                    byte[] buffer = new byte[16384];
                    long downloaded = 0;
                    long lastEmitMs = 0;
                    int read;

                    while ((read = in.read(buffer)) != -1) {
                        out.write(buffer, 0, read);
                        downloaded += read;

                        long now = System.currentTimeMillis();
                        if (now - lastEmitMs >= 120) {
                            lastEmitMs = now;
                            emitProgress(downloaded, totalBytes);
                        }
                    }
                    out.flush();
                    emitProgress(downloaded, totalBytes > 0 ? totalBytes : downloaded);
                }

                if (targetFile.exists()) {
                    //noinspection ResultOfMethodCallIgnored
                    targetFile.delete();
                }
                if (!partFile.renameTo(targetFile)) {
                    throw new Exception("保存安装包失败");
                }

                JSObject result = triggerSystemInstall(targetFile);
                call.resolve(result);
            } catch (Exception e) {
                call.reject("下载安装包失败：" + e.getMessage());
            } finally {
                if (conn != null) {
                    conn.disconnect();
                }
                isDownloading = false;
            }
        });
    }

    @PluginMethod
    public void installDownloaded(PluginCall call) {
        String fileName = call.getString("fileName", "laodiudiu-update.apk");
        File targetFile = getTargetApkFile(fileName);
        if (!targetFile.exists() || targetFile.length() == 0) {
            call.reject("未找到已下载的安装包");
            return;
        }
        try {
            JSObject result = triggerSystemInstall(targetFile);
            call.resolve(result);
        } catch (Exception e) {
            call.reject("调起安装失败：" + e.getMessage());
        }
    }

    private void emitProgress(long downloaded, long total) {
        int pct = total > 0 ? (int) Math.min(100, Math.round((downloaded * 100.0) / total)) : -1;
        JSObject data = new JSObject();
        data.put("progress", pct);
        data.put("downloadedBytes", downloaded);
        data.put("totalBytes", total);
        notifyListeners("downloadProgress", data);
    }

    private JSObject triggerSystemInstall(File apkFile) {
        Context context = getContext();
        JSObject res = new JSObject();
        res.put("filePath", apkFile.getAbsolutePath());

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
            && !context.getPackageManager().canRequestPackageInstalls()) {
            Intent settingsIntent = new Intent(
                Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES,
                Uri.parse("package:" + context.getPackageName())
            );
            settingsIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(settingsIntent);
            res.put("status", "need_permission");
            return res;
        }

        Uri apkUri = FileProvider.getUriForFile(
            context,
            context.getPackageName() + ".fileprovider",
            apkFile
        );
        Intent installIntent = new Intent(Intent.ACTION_VIEW);
        installIntent.setDataAndType(apkUri, "application/vnd.android.package-archive");
        installIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        installIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        context.startActivity(installIntent);

        res.put("status", "installing");
        return res;
    }
}
