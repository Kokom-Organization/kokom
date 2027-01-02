package dev.kokom.app

import android.Manifest
import android.app.*
import android.content.*
import android.content.pm.PackageManager
import android.location.*
import android.os.*
import java.net.HttpURLConnection
import java.net.URL

class LocationSharingService:Service(),LocationListener{
    private var group="";private var token="";private var until=0L;private var last=0L
    private val handler=Handler(Looper.getMainLooper())
    private lateinit var locations:LocationManager
    override fun onBind(intent:Intent?)=null
    override fun onProviderEnabled(provider:String){}
    override fun onProviderDisabled(provider:String){}
    @Deprecated("Legacy Android location callback") override fun onStatusChanged(provider:String,status:Int,extras:Bundle?){}
    override fun onCreate(){super.onCreate();locations=getSystemService(LocationManager::class.java);getSystemService(NotificationManager::class.java).createNotificationChannel(NotificationChannel("location","Live location",NotificationManager.IMPORTANCE_LOW))}
    override fun onStartCommand(intent:Intent?,flags:Int,startId:Int):Int{
        if(intent?.action=="stop"){stopSelf();return START_NOT_STICKY}
        group=intent?.getStringExtra("group")?:return START_NOT_STICKY;token=intent.getStringExtra("token")?:return START_NOT_STICKY;until=intent.getLongExtra("until",0)
        if(System.currentTimeMillis()>=until){stopSelf();return START_NOT_STICKY}
        val stop=PendingIntent.getService(this,0,Intent(this,LocationSharingService::class.java).setAction("stop"),PendingIntent.FLAG_IMMUTABLE)
        val open=PendingIntent.getActivity(this,0,Intent(this,MainActivity::class.java),PendingIntent.FLAG_IMMUTABLE)
        val notification=Notification.Builder(this,"location").setSmallIcon(dev.kokom.app.R.drawable.ic_kokom).setContentTitle("Kokom · Sharing live location").setContentText("Visible to this group until your sharing window ends.").setContentIntent(open).setOngoing(true).addAction(Notification.Action.Builder(null,"Stop sharing",stop).build()).build()
        startForeground(4243,notification)
        if(checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)!=PackageManager.PERMISSION_GRANTED&&checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION)!=PackageManager.PERMISSION_GRANTED){stopSelf();return START_NOT_STICKY}
        try{locations.requestLocationUpdates(LocationManager.NETWORK_PROVIDER,5000,10f,this);if(checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)==PackageManager.PERMISSION_GRANTED)locations.requestLocationUpdates(LocationManager.GPS_PROVIDER,5000,10f,this)}catch(_:Exception){stopSelf()}
        handler.postDelayed({stopSelf()},(until-System.currentTimeMillis()).coerceAtLeast(1))
        return START_NOT_STICKY
    }
    override fun onLocationChanged(point:Location){
        val now=System.currentTimeMillis();if(now>=until){stopSelf();return};if(now-last<4000)return;last=now
        val activeToken=token;val room=group
        Thread{try{val c=URL(BuildConfig.APP_ORIGIN+"/api/groups/$room/location").openConnection()as HttpURLConnection;c.requestMethod="PUT";c.connectTimeout=5000;c.readTimeout=5000;c.setRequestProperty("Authorization","Bearer $activeToken");c.setRequestProperty("Content-Type","application/json");c.doOutput=true;c.outputStream.use{it.write("{\"lat\":${point.latitude},\"lng\":${point.longitude}}".toByteArray())};val code=c.responseCode;c.disconnect();if(code in listOf(401,403,404,422))handler.post{stopSelf()}}catch(_:Exception){}}.start()
    }
    override fun onDestroy(){handler.removeCallbacksAndMessages(null);locations.removeUpdates(this);val room=group;val activeToken=token;token="";if(room.isNotEmpty())Thread{try{val c=URL(BuildConfig.APP_ORIGIN+"/api/groups/$room/location/share").openConnection()as HttpURLConnection;c.requestMethod="DELETE";c.connectTimeout=5000;c.readTimeout=5000;c.setRequestProperty("Authorization","Bearer $activeToken");c.responseCode;c.disconnect()}catch(_:Exception){}}.start();super.onDestroy()}
}
