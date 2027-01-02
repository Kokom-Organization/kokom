package dev.kokom.app

import android.Manifest
import android.annotation.SuppressLint
import android.app.*
import android.app.job.*
import android.content.*
import android.content.pm.PackageManager
import android.net.Uri
import android.os.*
import android.webkit.*
import java.util.UUID

class MainActivity : Activity() {
    private lateinit var web: WebView
    private var media: PermissionRequest? = null
    private var geo: Pair<String,GeolocationPermissions.Callback>? = null
    private var files: ValueCallback<Array<Uri>>? = null
    private var download: ByteArray? = null
    private fun trusted(uri: Uri): Boolean {
        val origin=Uri.parse(BuildConfig.APP_ORIGIN)
        return uri.scheme==origin.scheme && uri.host==origin.host && uri.port==origin.port
    }
    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(state: Bundle?) {
        super.onCreate(state)
        window.statusBarColor=0xff191720.toInt(); window.navigationBarColor=0xff191720.toInt()
        web=WebView(this)
        web.settings.apply { javaScriptEnabled=true; domStorageEnabled=true; allowFileAccess=false; allowContentAccess=true; mixedContentMode=WebSettings.MIXED_CONTENT_NEVER_ALLOW; mediaPlaybackRequiresUserGesture=true; setGeolocationEnabled(true); safeBrowsingEnabled=true }
        web.addJavascriptInterface(Bridge(),"KokomAndroid")
        web.webViewClient=object:WebViewClient(){
            override fun shouldOverrideUrlLoading(view:WebView,request:WebResourceRequest):Boolean {
                if(trusted(request.url))return false
                if(request.isForMainFrame && request.url.scheme in listOf("https","mailto"))startActivity(Intent(Intent.ACTION_VIEW,request.url))
                return true
            }
            override fun onReceivedError(view:WebView,request:WebResourceRequest,error:WebResourceError){
                if(request.isForMainFrame) AlertDialog.Builder(this@MainActivity).setTitle("Kokom is offline").setMessage("Your encrypted outbox is kept on this device. Reconnect to your Kokom server and retry.").setPositiveButton("Retry"){_,_->view.reload()}.setNegativeButton("Later",null).show()
            }
        }
        web.webChromeClient=object:WebChromeClient(){
            override fun onPermissionRequest(request:PermissionRequest){runOnUiThread{
                if(!trusted(request.origin)){request.deny();return@runOnUiThread}
                val needed=mutableListOf<String>()
                if(request.resources.contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE))needed+=Manifest.permission.RECORD_AUDIO
                if(request.resources.contains(PermissionRequest.RESOURCE_VIDEO_CAPTURE))needed+=Manifest.permission.CAMERA
                if(needed.isEmpty()){request.deny();return@runOnUiThread}
                media=request
                if(needed.all{checkSelfPermission(it)==PackageManager.PERMISSION_GRANTED})grantMedia() else requestPermissions(needed.toTypedArray(),20)
            }}
            override fun onPermissionRequestCanceled(request:PermissionRequest){if(media===request)media=null}
            override fun onGeolocationPermissionsShowPrompt(origin:String,callback:GeolocationPermissions.Callback){
                if(!trusted(Uri.parse(origin))){callback.invoke(origin,false,false);return}
                geo=origin to callback
                if(checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)==PackageManager.PERMISSION_GRANTED)grantGeo() else requestPermissions(arrayOf(Manifest.permission.ACCESS_FINE_LOCATION,Manifest.permission.ACCESS_COARSE_LOCATION),21)
            }
            override fun onShowFileChooser(view:WebView,callback:ValueCallback<Array<Uri>>,params:FileChooserParams):Boolean {
                files?.onReceiveValue(null); files=callback
                return try{startActivityForResult(params.createIntent(),22);true}catch(_:Exception){files=null;false}
            }
        }
        setContentView(web)
        val destination=intent.getStringExtra("path")?.takeIf{it=="/notifications"||Regex("/secure/[a-f0-9-]{36}",RegexOption.IGNORE_CASE).matches(it)}?:"/groups"
        if(state==null)web.loadUrl(BuildConfig.APP_ORIGIN+destination)else web.restoreState(state)
    }
    private fun grantMedia(){val request=media?:return;media=null;val granted=request.resources.filter{it==PermissionRequest.RESOURCE_AUDIO_CAPTURE&&checkSelfPermission(Manifest.permission.RECORD_AUDIO)==PackageManager.PERMISSION_GRANTED||it==PermissionRequest.RESOURCE_VIDEO_CAPTURE&&checkSelfPermission(Manifest.permission.CAMERA)==PackageManager.PERMISSION_GRANTED};if(granted.isEmpty())request.deny()else request.grant(granted.toTypedArray())}
    private fun grantGeo(){geo?.let{it.second.invoke(it.first,checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)==PackageManager.PERMISSION_GRANTED||checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION)==PackageManager.PERMISSION_GRANTED,false)};geo=null}
    override fun onRequestPermissionsResult(code:Int,permissions:Array<out String>,results:IntArray){super.onRequestPermissionsResult(code,permissions,results);if(code==20)grantMedia();if(code==21)grantGeo();if(code==25&&results.all{it==PackageManager.PERMISSION_GRANTED})pushToken()}
    private fun pushToken(){
        if(com.google.firebase.FirebaseApp.getApps(this).isEmpty()){AlertDialog.Builder(this).setTitle("Notifications need configuration").setMessage("Add your Firebase Android configuration when building Kokom.").setPositiveButton("OK",null).show();return}
        com.google.firebase.messaging.FirebaseMessaging.getInstance().token.addOnSuccessListener{token->web.evaluateJavascript("window.dispatchEvent(new CustomEvent('kokom-native-push',{detail:{token:"+org.json.JSONObject.quote(token)+"}}));true;",null)}
    }
    @Deprecated("Android legacy activity result") override fun onActivityResult(request:Int,result:Int,data:Intent?){super.onActivityResult(request,result,data);if(request==22){files?.onReceiveValue(WebChromeClient.FileChooserParams.parseResult(result,data));files=null};if(request==24){val bytes=download;download=null;val uri=data?.data;if(result==RESULT_OK&&uri!=null&&bytes!=null)Thread{runCatching{contentResolver.openOutputStream(uri)?.use{it.write(bytes)}}}.start()}}
    override fun onSaveInstanceState(state:Bundle){web.saveState(state);super.onSaveInstanceState(state)}
    @Deprecated("Android back navigation") override fun onBackPressed(){if(web.canGoBack())web.goBack()else super.onBackPressed()}
    override fun onDestroy(){media?.deny();files?.onReceiveValue(null);web.removeJavascriptInterface("KokomAndroid");web.destroy();super.onDestroy()}
    inner class Bridge {
        @JavascriptInterface fun requestPushToken(){runOnUiThread{if(Build.VERSION.SDK_INT>=33&&checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED)requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS),25)else pushToken()}}
        @JavascriptInterface fun saveFile(name:String,type:String,data:String){
            if(data.length>12000000||name.length>150||name.contains('/')||name.contains('\\'))return
            val bytes=runCatching{android.util.Base64.decode(data,android.util.Base64.DEFAULT)}.getOrNull()?:return
            runOnUiThread{download=bytes;startActivityForResult(Intent(Intent.ACTION_CREATE_DOCUMENT).apply{addCategory(Intent.CATEGORY_OPENABLE);setType(type);putExtra(Intent.EXTRA_TITLE,name)},24)}
        }
        @JavascriptInterface fun scheduleOutbox(uid:String){
            if(runCatching{UUID.fromString(uid).toString()==uid}.getOrDefault(false)){
                val extras=PersistableBundle().apply{putString("uid",uid)}
                val job=JobInfo.Builder(4242,ComponentName(this@MainActivity,OutboxJob::class.java)).setExtras(extras).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setPersisted(true).setBackoffCriteria(30000,JobInfo.BACKOFF_POLICY_EXPONENTIAL).build()
                getSystemService(JobScheduler::class.java).schedule(job)
            }
        }
        @JavascriptInterface fun cancelOutbox(){getSystemService(JobScheduler::class.java).cancel(4242);stopService(Intent(this@MainActivity,LocationSharingService::class.java));getSystemService(NotificationManager::class.java).cancelAll();if(com.google.firebase.FirebaseApp.getApps(this@MainActivity).isNotEmpty())com.google.firebase.messaging.FirebaseMessaging.getInstance().deleteToken()}
        @JavascriptInterface fun startLocation(group:String,token:String,until:Double){runOnUiThread{
            if(!runCatching{UUID.fromString(group).toString()==group}.getOrDefault(false)||until<=System.currentTimeMillis()||until>System.currentTimeMillis()+28800000||token.length>8192)return@runOnUiThread
            AlertDialog.Builder(this@MainActivity).setTitle("Share location in the background?").setMessage("Kokom will show a persistent notification while sharing with this group. Sharing stops at expiry, sign-out, or when you tap Stop.").setNegativeButton("Keep in foreground",null).setPositiveButton("Share"){_,_->
                if(checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION)!=PackageManager.PERMISSION_GRANTED&&checkSelfPermission(Manifest.permission.ACCESS_COARSE_LOCATION)!=PackageManager.PERMISSION_GRANTED)return@setPositiveButton
                if(Build.VERSION.SDK_INT>=33&&checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)!=PackageManager.PERMISSION_GRANTED)requestPermissions(arrayOf(Manifest.permission.POST_NOTIFICATIONS),23)
                startForegroundService(Intent(this@MainActivity,LocationSharingService::class.java).putExtra("group",group).putExtra("token",token).putExtra("until",until.toLong()))
            }.show()
        }}
        @JavascriptInterface fun stopLocation(){stopService(Intent(this@MainActivity,LocationSharingService::class.java))}
    }
}
