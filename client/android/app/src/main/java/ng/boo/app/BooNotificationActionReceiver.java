package ng.boo.app;

import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import android.os.Bundle;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.app.RemoteInput;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.Executors;
import org.json.JSONObject;

public class BooNotificationActionReceiver extends BroadcastReceiver {
  public static final String ACTION_REPLY = "ng.boo.app.ACTION_NOTIF_REPLY";
  public static final String ACTION_MARK_READ = "ng.boo.app.ACTION_NOTIF_MARK_READ";
  public static final String KEY_TEXT_REPLY = "boo_key_text_reply";
  public static final String EXTRA_NOTIF_INT_ID = "notif_int_id";
  public static final String EXTRA_NOTIF_ID = "notif_id";
  public static final String EXTRA_NOTIF_TYPE = "notif_type";
  public static final String EXTRA_TARGET_ID = "target_id";

  public static void attachActions(
    Context context,
    NotificationCompat.Builder builder,
    int notifIntId,
    String notificationId,
    String type,
    String route
  ) {
    if (type == null || route == null) return;
    boolean isMessage = "MESSAGE".equals(type) && route.startsWith("chat:");
    boolean isReplyablePost = ("COMMENT".equals(type) || "REPLY".equals(type)) && route.startsWith("post:");
    if (!isMessage && !isReplyablePost) return;

    String targetId = route.substring(route.indexOf(':') + 1);
    if (targetId.isEmpty()) return;

    // 1. Inline Direct Reply action
    RemoteInput remoteInput = new RemoteInput.Builder(KEY_TEXT_REPLY)
      .setLabel(isMessage ? "Reply..." : "Write a reply...")
      .build();

    Intent replyIntent = new Intent(context, BooNotificationActionReceiver.class);
    replyIntent.setAction(ACTION_REPLY);
    replyIntent.putExtra(EXTRA_NOTIF_INT_ID, notifIntId);
    replyIntent.putExtra(EXTRA_NOTIF_ID, notificationId != null ? notificationId : "");
    replyIntent.putExtra(EXTRA_NOTIF_TYPE, type);
    replyIntent.putExtra(EXTRA_TARGET_ID, targetId);

    int replyFlags = PendingIntent.FLAG_UPDATE_CURRENT;
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
      replyFlags |= PendingIntent.FLAG_MUTABLE;
    }
    PendingIntent replyPendingIntent = PendingIntent.getBroadcast(
      context,
      notifIntId * 31 + 1,
      replyIntent,
      replyFlags
    );

    NotificationCompat.Action replyAction = new NotificationCompat.Action.Builder(
      0,
      "Reply",
      replyPendingIntent
    )
      .addRemoteInput(remoteInput)
      .setAllowGeneratedReplies(true)
      .build();

    builder.addAction(replyAction);

    // 2. Mark as read action (for DMs)
    if (isMessage) {
      Intent readIntent = new Intent(context, BooNotificationActionReceiver.class);
      readIntent.setAction(ACTION_MARK_READ);
      readIntent.putExtra(EXTRA_NOTIF_INT_ID, notifIntId);
      readIntent.putExtra(EXTRA_NOTIF_ID, notificationId != null ? notificationId : "");
      readIntent.putExtra(EXTRA_NOTIF_TYPE, type);
      readIntent.putExtra(EXTRA_TARGET_ID, targetId);

      int readFlags = PendingIntent.FLAG_UPDATE_CURRENT;
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        readFlags |= PendingIntent.FLAG_IMMUTABLE;
      }
      PendingIntent readPendingIntent = PendingIntent.getBroadcast(
        context,
        notifIntId * 31 + 2,
        readIntent,
        readFlags
      );

      builder.addAction(0, "Mark as read", readPendingIntent);
    }
  }

  private int postJson(String urlStr, String token, String jsonBody) {
    HttpURLConnection conn = null;
    try {
      conn = (HttpURLConnection) new URL(urlStr).openConnection();
      conn.setRequestMethod("POST");
      conn.setConnectTimeout(10000);
      conn.setReadTimeout(10000);
      conn.setRequestProperty("Authorization", "Bearer " + token);
      conn.setRequestProperty("Content-Type", "application/json");
      conn.setDoOutput(true);
      if (jsonBody != null) {
        try (OutputStream os = conn.getOutputStream()) {
          os.write(jsonBody.getBytes(StandardCharsets.UTF_8));
        }
      }
      return conn.getResponseCode();
    } catch (Exception ignored) {
      return -1;
    } finally {
      if (conn != null) conn.disconnect();
    }
  }

  @Override
  public void onReceive(final Context context, final Intent intent) {
    if (intent == null || intent.getAction() == null) return;
    final String action = intent.getAction();
    final int notifIntId = intent.getIntExtra(EXTRA_NOTIF_INT_ID, 0);
    final String notificationId = intent.getStringExtra(EXTRA_NOTIF_ID);
    final String type = intent.getStringExtra(EXTRA_NOTIF_TYPE);
    final String targetId = intent.getStringExtra(EXTRA_TARGET_ID);

    Bundle remoteInput = RemoteInput.getResultsFromIntent(intent);
    final String replyText = remoteInput != null && remoteInput.getCharSequence(KEY_TEXT_REPLY) != null
      ? remoteInput.getCharSequence(KEY_TEXT_REPLY).toString().trim()
      : "";

    final PendingResult pendingResult = goAsync();
    Executors.newSingleThreadExecutor().execute(() -> {
      try {
        SharedPreferences prefs = context.getSharedPreferences(
          BooNotificationJobService.PREFS_NAME,
          Context.MODE_PRIVATE
        );
        String apiBase = prefs.getString(BooNotificationJobService.KEY_API_BASE, "");
        String token = BooSecureStorage.getString(context, BooNotificationJobService.KEY_AUTH_TOKEN);
        if (token == null) token = "";

        boolean actionSucceeded = true;
        if (apiBase != null && !apiBase.isEmpty() && token != null && !token.isEmpty()) {
          String base = apiBase.replaceAll("/+$", "");

          if (ACTION_REPLY.equals(action) && !replyText.isEmpty() && targetId != null && !targetId.isEmpty()) {
            JSONObject body = new JSONObject();
            int code = -1;
            if ("MESSAGE".equals(type)) {
              body.put("body", replyText);
              code = postJson(base + "/api/messages/" + targetId, token, body.toString());
            } else if ("COMMENT".equals(type) || "REPLY".equals(type)) {
              body.put("content", replyText);
              code = postJson(base + "/api/posts/" + targetId + "/comments", token, body.toString());
            }
            actionSucceeded = code >= 200 && code < 300;
          }

          if (actionSucceeded && notificationId != null && !notificationId.isEmpty()) {
            postJson(base + "/api/notifications/" + notificationId + "/read", token, "{}");
          }
        } else {
          actionSucceeded = false;
        }

        if (notifIntId != 0) {
          if (actionSucceeded) {
            NotificationManagerCompat.from(context).cancel(notifIntId);
          } else {
            // Re-post notification with failure hint instead of pretending the reply was sent
            NotificationCompat.Builder errBuilder = new NotificationCompat.Builder(
              context,
              BooNotificationJobService.NOTIF_CHANNEL_ID
            )
              .setSmallIcon(R.drawable.ic_stat_boo)
              .setColor(android.graphics.Color.parseColor("#13B882"))
              .setContentTitle("Reply could not be sent")
              .setContentText("Tap to open Boo and retry.")
              .setPriority(NotificationCompat.PRIORITY_DEFAULT)
              .setAutoCancel(true);
            try {
              NotificationManagerCompat.from(context).notify(notifIntId, errBuilder.build());
            } catch (SecurityException ignored) {}
          }
        }
      } catch (Exception ignored) {
        // Ignore
      } finally {
        pendingResult.finish();
      }
    });
  }
}
