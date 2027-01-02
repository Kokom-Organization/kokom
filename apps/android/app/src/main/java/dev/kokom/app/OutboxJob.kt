package dev.kokom.app

import android.annotation.SuppressLint
import android.app.job.*
import android.os.*
import android.webkit.*
import java.util.UUID

class OutboxJob:JobService(){
    private val handler=Handler(Looper.getMainLooper())
    private var view:WebView?=null
    private var current:JobParameters?=null
    @SuppressLint("SetJavaScriptEnabled") override fun onStartJob(params:JobParameters):Boolean{
        val uid=params.extras.getString("uid")?:return false
        if(!runCatching{UUID.fromString(uid).toString()==uid}.getOrDefault(false))return false
        current=params
        val origin=BuildConfig.APP_ORIGIN
        val page="$origin/kokom-background.html?uid=$uid"
        val web=WebView(this);view=web
        web.settings.apply{javaScriptEnabled=true;domStorageEnabled=true;allowFileAccess=false;allowContentAccess=false;mixedContentMode=WebSettings.MIXED_CONTENT_NEVER_ALLOW;cacheMode=WebSettings.LOAD_NO_CACHE}
        web.addJavascriptInterface(object{@JavascriptInterface fun finish(ok:Boolean){handler.post{complete(!ok)}}},"KokomOutbox")
        web.webViewClient=object:WebViewClient(){
            override fun shouldOverrideUrlLoading(v:WebView,r:WebResourceRequest)=true
            override fun shouldInterceptRequest(v:WebView,r:WebResourceRequest):WebResourceResponse?{
                val u=r.url.toString()
                val background=u=="$origin/api/secure/background"||(origin=="http://localhost:5173"&&u=="http://localhost:8080/api/secure/background")
                if(u==page||u=="$origin/kokom-worker.js"||background)return null
                return WebResourceResponse("text/plain","UTF-8",403,"Blocked",emptyMap(),"".byteInputStream())
            }
            override fun onReceivedError(v:WebView,r:WebResourceRequest,e:WebResourceError){if(r.isForMainFrame)complete(true)}
        }
        handler.postDelayed({complete(true)},60000)
        web.loadUrl(page)
        return true
    }
    private fun complete(retry:Boolean){val params=current?:return;current=null;dispose();jobFinished(params,retry)}
    private fun dispose(){handler.removeCallbacksAndMessages(null);view?.removeJavascriptInterface("KokomOutbox");view?.destroy();view=null}
    override fun onStopJob(params:JobParameters):Boolean{current=null;dispose();return true}
}
