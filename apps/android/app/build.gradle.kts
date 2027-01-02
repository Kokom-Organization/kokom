plugins { id("com.android.application"); id("org.jetbrains.kotlin.android") }
if(file("google-services.json").exists())apply(plugin="com.google.gms.google-services")
val appOrigin = providers.gradleProperty("kokomOrigin").orElse("http://localhost:5173").get().trimEnd('/')
require(appOrigin == "http://localhost:5173" || Regex("https://[A-Za-z0-9.-]+(:[0-9]+)?").matches(appOrigin)) { "Use an HTTPS origin, or http://localhost:5173 for USB development." }
android {
    namespace = "dev.kokom.app"
    compileSdk = 35
    defaultConfig {
        applicationId = "dev.kokom.app"
        minSdk = 26
        targetSdk = 35
        versionCode = 1
        versionName = "1.0"
        buildConfigField("String", "APP_ORIGIN", "\"$appOrigin\"")
    }
    buildFeatures { buildConfig = true }
    signingConfigs {
        if (System.getenv("KOKOM_KEYSTORE") != null) create("release") {
            storeFile = file(System.getenv("KOKOM_KEYSTORE"))
            storePassword = System.getenv("KOKOM_STORE_PASSWORD")
            keyAlias = System.getenv("KOKOM_KEY_ALIAS")
            keyPassword = System.getenv("KOKOM_KEY_PASSWORD")
        }
    }
    buildTypes {
        getByName("release") {
            isMinifyEnabled = false
            signingConfig = signingConfigs.findByName("release")
        }
    }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    kotlinOptions { jvmTarget = "17" }
}
tasks.matching { it.name.contains("Release") }.configureEach {
    doFirst {
        require(appOrigin.startsWith("https://")) { "Release builds require HTTPS." }
        require(System.getenv("KOKOM_KEYSTORE") != null) { "Set the release signing environment variables." }
    }
}
dependencies {
    implementation(platform("com.google.firebase:firebase-bom:33.7.0"))
    implementation("com.google.firebase:firebase-messaging")
}
