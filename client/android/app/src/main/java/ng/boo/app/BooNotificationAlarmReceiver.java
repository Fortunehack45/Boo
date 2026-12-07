package ng.boo.app;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;
import java.util.concurrent.Executors;

/**
 * Reliable background notification poller using AlarmManager.setAndAllowWhileIdle
 * so users receive DM, reply, comment, and follower alerts promptly even when
 * Boo is closed or in the background (Android JobScheduler periodic jobs are
 * throttled to >= 15 minutes and delayed by Doze).
 */
public class BooNotificationAlarmReceiver extends BroadcastReceiver {
  public static final String ACTION_POLL = "ng.boo.app.ACTION_POLL_NOTIFS";
  private static final int REQUEST_CODE = 4502;
  public static final long POLL_INTERVAL_MS = 5_000L;

  public static void scheduleNext(Context context, long delayMs) {
    SharedPreferences prefs = context.getSharedPreferences(
      BooNotificationJobService.PREFS_NAME,
      Context.MODE_PRIVATE
    );
    String token = BooSecureStorage.getString(context, BooNotificationJobService.KEY_AUTH_TOKEN);
    String notifyRt = BooSecureStorage.getString(context, BooNotificationJobService.KEY_NOTIFY_RT);
    if ((token == null || token.isEmpty()) && (notifyRt == null || notifyRt.isEmpty())) {
      return;
    }

    AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
    if (am == null) return;

    Intent intent = new Intent(context, BooNotificationAlarmReceiver.class);
    intent.setAction(ACTION_POLL);
    int flags = PendingIntent.FLAG_UPDATE_CURRENT;
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      flags |= PendingIntent.FLAG_IMMUTABLE;
    }
    PendingIntent pi = PendingIntent.getBroadcast(context, REQUEST_CODE, intent, flags);

    long triggerAt = System.currentTimeMillis() + Math.max(5_000L, delayMs);
    try {
      boolean canExact = Build.VERSION.SDK_INT < Build.VERSION_CODES.S || am.canScheduleExactAlarms();
      if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M && canExact) {
        am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi);
      } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
        am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAt, pi);
      } else {
        am.setExact(AlarmManager.RTC_WAKEUP, triggerAt, pi);
      }
    } catch (Exception ignored) {
      // Fall back to JobScheduler
    }
  }

  public static void cancel(Context context) {
    AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
    if (am == null) return;
    Intent intent = new Intent(context, BooNotificationAlarmReceiver.class);
    intent.setAction(ACTION_POLL);
    int flags = PendingIntent.FLAG_NO_CREATE;
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
      flags |= PendingIntent.FLAG_IMMUTABLE;
    }
    PendingIntent pi = PendingIntent.getBroadcast(context, REQUEST_CODE, intent, flags);
    if (pi != null) {
      am.cancel(pi);
      pi.cancel();
    }
  }

  @Override
  public void onReceive(final Context context, final Intent intent) {
    String action = intent != null ? intent.getAction() : null;
    if (Intent.ACTION_BOOT_COMPLETED.equals(action) || Intent.ACTION_MY_PACKAGE_REPLACED.equals(action)) {
      BooNotificationJobService.schedule(context);
      scheduleNext(context, 15_000L);
      return;
    }

    final PendingResult pendingResult = goAsync();
    Executors.newSingleThreadExecutor().execute(() -> {
      try {
        BooNotificationJobService.fetchAndShow(context);
      } finally {
        scheduleNext(context, POLL_INTERVAL_MS);
        pendingResult.finish();
      }
    });
  }
}
