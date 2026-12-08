package ng.boo.app;

import android.Manifest;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Color;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Set;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

public class BooNotificationJobService extends JobService {
  public static final String PREFS_NAME = "boo_bg_notify";
  public static final String KEY_API_BASE = "api_base";
  public static final String KEY_AUTH_TOKEN = "auth_token";
  public static final String KEY_NOTIFY_RT = "notify_rt";
  public static final String KEY_SEEN_IDS = "seen_ids";
  public static final String KEY_NEEDS_SEED = "needs_seed";
  public static final String NOTIF_CHANNEL_ID = "boo_alerts_v1";
  private static final int JOB_ID = 4501;

  private final ExecutorService executor = Executors.newSingleThreadExecutor();

  public static void schedule(Context context) {
    JobScheduler scheduler = (JobScheduler) context.getSystemService(Context.JOB_SCHEDULER_SERVICE);
    if (scheduler == null) return;

    ComponentName component = new ComponentName(context, BooNotificationJobService.class);
    JobInfo.Builder builder = new JobInfo.Builder(JOB_ID, component)
      .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
      .setPersisted(true);

    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
      builder.setPeriodic(15 * 60 * 1000L, 5 * 60 * 1000L);
    } else {
      builder.setPeriodic(15 * 60 * 1000L);
    }

    try {
      scheduler.schedule(builder.build());
    } catch (Exception ignored) {
      // Ignore if system restricts scheduling
    }
  }

  public static void cancel(Context context) {
    JobScheduler scheduler = (JobScheduler) context.getSystemService(Context.JOB_SCHEDULER_SERVICE);
    if (scheduler != null) {
      scheduler.cancel(JOB_ID);
    }
  }

  public static void markSeenIds(Context context, List<String> ids) {
    SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
    if (ids != null && !ids.isEmpty()) {
      Set<String> seen = loadSeenIds(prefs);
      seen.addAll(ids);
      saveSeenIds(prefs, seen);
    }
    if (prefs.getBoolean(KEY_NEEDS_SEED, false)) {
      prefs.edit().putBoolean(KEY_NEEDS_SEED, false).apply();
    }
  }

  private static Set<String> loadSeenIds(SharedPreferences prefs) {
    String raw = prefs.getString(KEY_SEEN_IDS, "");
    LinkedHashSet<String> set = new LinkedHashSet<>();
    if (raw != null && !raw.isEmpty()) {
      for (String part : raw.split(",")) {
        if (!part.isEmpty()) set.add(part);
      }
    }
    return set;
  }

  private static void saveSeenIds(SharedPreferences prefs, Set<String> seen) {
    List<String> list = new ArrayList<>(seen);
    if (list.size() > 120) {
      list = list.subList(list.size() - 120, list.size());
    }
    StringBuilder sb = new StringBuilder();
    for (int i = 0; i < list.size(); i++) {
      if (i > 0) sb.append(',');
      sb.append(list.get(i));
    }
    prefs.edit().putString(KEY_SEEN_IDS, sb.toString()).apply();
  }

  private static void ensureChannel(Context context) {
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
      NotificationChannel channel = new NotificationChannel(
        NOTIF_CHANNEL_ID,
        "Boo Notifications",
        NotificationManager.IMPORTANCE_HIGH
      );
      channel.setDescription("Messages, likes, comments, replies, and new followers");
      channel.enableVibration(true);
      channel.enableLights(true);
      channel.setLightColor(Color.parseColor("#10B981"));
      NotificationManager manager = context.getSystemService(NotificationManager.class);
      if (manager != null) {
        manager.createNotificationChannel(channel);
      }
    }
  }

  private static String buildRoute(JSONObject n) {
    String type = n.optString("type", "");
    String actorId = n.optString("actor_id", "");
    String actorUsername = n.optString("actor_username", "");
    String targetId = n.optString("target_id", "");
    if ("MESSAGE".equals(type) && !actorId.isEmpty()) return "chat:" + actorId;
    if (Arrays.asList("TAG", "LIKE", "REPOST", "COLLAB", "COMMENT", "REPLY", "POST").contains(type) && !targetId.isEmpty()) {
      return "post:" + targetId;
    }
    if (!actorUsername.isEmpty()) return "profile:" + actorUsername;
    if (!actorId.isEmpty()) return "profile:" + actorId;
    return "notifications";
  }

  private static String refreshNotifyAccessToken(Context context, String apiBase) {
    try {
      String rt = BooSecureStorage.getString(context, KEY_NOTIFY_RT);
      if (rt == null || rt.isEmpty()) return "";
      String refreshUrl = apiBase.replaceAll("/+$", "") + "/api/auth/refresh";
      HttpURLConnection conn = (HttpURLConnection) new URL(refreshUrl).openConnection();
      conn.setRequestMethod("POST");
      conn.setConnectTimeout(10000);
      conn.setReadTimeout(10000);
      conn.setDoOutput(true);
      conn.setRequestProperty("Content-Type", "application/json");
      conn.setRequestProperty("Accept", "application/json");
      conn.setRequestProperty("X-Boo-Platform", "android");
      JSONObject body = new JSONObject();
      body.put("refreshToken", rt);
      body.put("setActive", false);
      byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
      try (OutputStream os = conn.getOutputStream()) {
        os.write(bytes);
      }
      int code = conn.getResponseCode();
      if (code < 200 || code >= 300) {
        conn.disconnect();
        return "";
      }
      BufferedReader reader = new BufferedReader(new InputStreamReader(conn.getInputStream()));
      StringBuilder sb = new StringBuilder();
      String line;
      while ((line = reader.readLine()) != null) {
        sb.append(line);
      }
      reader.close();
      conn.disconnect();
      JSONObject resp = new JSONObject(sb.toString());
      String newAccess = resp.optString("token", "");
      String newRefresh = resp.optString("refreshToken", "");
      if (!newRefresh.isEmpty()) {
        boolean rtSaved = BooSecureStorage.putString(context, KEY_NOTIFY_RT, newRefresh);
        if (!rtSaved) {
          return "";
        }
      }
      if (!newAccess.isEmpty()) {
        BooSecureStorage.putString(context, KEY_AUTH_TOKEN, newAccess);
      }
      return newAccess;
    } catch (Exception ignored) {
      return "";
    }
  }

  public static synchronized void fetchAndShow(Context context) {
    try {
      SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
      String apiBase = prefs.getString(KEY_API_BASE, "");
      if (apiBase == null || apiBase.isEmpty()) {
        return;
      }
      String token = BooSecureStorage.getString(context, KEY_AUTH_TOKEN);
      if (token == null) token = "";
      if (token.isEmpty()) {
        token = refreshNotifyAccessToken(context, apiBase);
      }
      if (token.isEmpty()) {
        return;
      }

      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        if (ContextCompat.checkSelfPermission(context, Manifest.permission.POST_NOTIFICATIONS)
            != PackageManager.PERMISSION_GRANTED) {
          return;
        }
      }

      String endpoint = apiBase.replaceAll("/+$", "") + "/api/notifications";
      HttpURLConnection conn = (HttpURLConnection) new URL(endpoint).openConnection();
      conn.setRequestMethod("GET");
      conn.setConnectTimeout(10000);
      conn.setReadTimeout(10000);
      conn.setRequestProperty("Authorization", "Bearer " + token);
      conn.setRequestProperty("Accept", "application/json");

      int code = conn.getResponseCode();
      if (code == 401) {
        conn.disconnect();
        String refreshed = refreshNotifyAccessToken(context, apiBase);
        if (refreshed.isEmpty()) return;
        conn = (HttpURLConnection) new URL(endpoint).openConnection();
        conn.setRequestMethod("GET");
        conn.setConnectTimeout(10000);
        conn.setReadTimeout(10000);
        conn.setRequestProperty("Authorization", "Bearer " + refreshed);
        conn.setRequestProperty("Accept", "application/json");
        code = conn.getResponseCode();
      }
      if (code < 200 || code >= 300) {
        conn.disconnect();
        return;
      }

      BufferedReader reader = new BufferedReader(new InputStreamReader(conn.getInputStream()));
      StringBuilder sb = new StringBuilder();
      String line;
      while ((line = reader.readLine()) != null) {
        sb.append(line);
      }
      reader.close();
      conn.disconnect();

      JSONObject root = new JSONObject(sb.toString());
      JSONArray items = root.optJSONArray("notifications");
      if (items == null || items.length() == 0) {
        return;
      }

      Set<String> seen = loadSeenIds(prefs);
      boolean needsSeed = prefs.getBoolean(KEY_NEEDS_SEED, false);
      if (needsSeed) {
        for (int i = 0; i < items.length(); i++) {
          JSONObject n = items.optJSONObject(i);
          if (n == null) continue;
          String id = n.optString("id", "");
          if (!id.isEmpty()) seen.add(id);
        }
        saveSeenIds(prefs, seen);
        prefs.edit().putBoolean(KEY_NEEDS_SEED, false).apply();
        return;
      }

      ensureChannel(context);

      List<JSONObject> fresh = new ArrayList<>();
      for (int i = 0; i < items.length(); i++) {
        JSONObject n = items.optJSONObject(i);
        if (n == null) continue;
        String id = n.optString("id", "");
        int isRead = n.optInt("is_read", 0);
        if (!id.isEmpty() && isRead == 0 && !seen.contains(id)) {
          fresh.add(n);
        }
        if (!id.isEmpty()) {
          seen.add(id);
        }
      }

      saveSeenIds(prefs, seen);

      int start = Math.max(0, fresh.size() - 5);
      for (int i = fresh.size() - 1; i >= start; i--) {
        JSONObject n = fresh.get(i);
        String id = n.optString("id", "");
        String type = n.optString("type", "");
        String title = n.optString("title", "Boo");
        String body = n.optString("body", "");
        String route = buildRoute(n);

        Intent tapIntent = new Intent(context, MainActivity.class);
        tapIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        tapIntent.putExtra("boo_route", route);

        int notifId = !id.isEmpty() ? id.hashCode() : (int) (System.currentTimeMillis() & 0x7fffffff);
        int flags = PendingIntent.FLAG_UPDATE_CURRENT;
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
          flags |= PendingIntent.FLAG_IMMUTABLE;
        }
        PendingIntent pendingIntent = PendingIntent.getActivity(context, notifId, tapIntent, flags);

        String category = "MESSAGE".equals(type)
          ? NotificationCompat.CATEGORY_MESSAGE
          : NotificationCompat.CATEGORY_SOCIAL;

        NotificationCompat.Builder builder = new NotificationCompat.Builder(context, NOTIF_CHANNEL_ID)
          .setSmallIcon(context.getApplicationInfo().icon)
          .setContentTitle(title.isEmpty() ? "Boo" : title)
          .setContentText(body)
          .setStyle(new NotificationCompat.BigTextStyle().bigText(body))
          .setColor(Color.parseColor("#10B981"))
          .setPriority(NotificationCompat.PRIORITY_HIGH)
          .setCategory(category)
          .setDefaults(NotificationCompat.DEFAULT_ALL)
          .setAutoCancel(true)
          .setContentIntent(pendingIntent);

        BooNotificationActionReceiver.attachActions(context, builder, notifId, id, type, route);

        try {
          NotificationManagerCompat.from(context).notify(notifId, builder.build());
        } catch (SecurityException ignored) {
          // Permission revoked
        }
      }
    } catch (Exception ignored) {
      // Silent background fetch failure
    }
  }

  @Override
  public boolean onStartJob(final JobParameters params) {
    executor.execute(() -> {
      try {
        fetchAndShow(BooNotificationJobService.this);
      } finally {
        jobFinished(params, false);
      }
    });
    return true;
  }

  @Override
  public boolean onStopJob(JobParameters params) {
    return true;
  }
}
