package dev.kokom.app
import android.Manifest
import android.app.*
import android.content.Intent
import android.content.pm.PackageManager
import com.google.firebase.messaging.*
class KokomMessagingService:FirebaseMessagingService(){
    override fun onMessageReceived(message:RemoteMessage){
        if(android.os.Build.VERSION.SDK_INT>=33&&checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED)return
        val path=message.data["url"]?.takeIf{it=="/notifications"||Regex("/secure/[a-f0-9-]{36}",RegexOption.IGNORE_CASE).matches(it)}?:"/notifications"
        val manager=getSystemService(NotificationManager::class.java)
        manager.createNotificationChannel(NotificationChannel("messages","Kokom updates",NotificationManager.IMPORTANCE_HIGH))
        val pending=PendingIntent.getActivity(this,4244,Intent(this,MainActivity::class.java).putExtra("path",path).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP),PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE)
        manager.notify(4244,Notification.Builder(this,"messages").setSmallIcon(R.drawable.ic_kokom).setContentTitle("Kokom").setContentText("You have a new update. Open Kokom to view it.").setContentIntent(pending).setAutoCancel(true).build())
    }
}
