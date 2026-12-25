package id.pscorp.app

import com.google.firebase.messaging.FirebaseMessagingService
import com.google.firebase.messaging.RemoteMessage

class PushService : FirebaseMessagingService() {
    override fun onNewToken(token: String) {
        Prefs.setFcm(this, token)
        runCatching { MainActivity.current()?.bridge?.emit("fcm", "\"token\":" + org.json.JSONObject.quote(token)) }
    }

    override fun onMessageReceived(msg: RemoteMessage) {
        val title = msg.notification?.title ?: msg.data["title"] ?: getString(R.string.app_name)
        val body = msg.notification?.body ?: msg.data["body"] ?: ""
        Push.show(this, title, body, msg.data["go"])
        // aplikasi sedang terbuka → minta UI sinkron sekarang
        runCatching { MainActivity.current()?.bridge?.emit("push", "") }
    }
}
