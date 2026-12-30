plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.plugin.compose")
    id("io.github.takahirom.roborazzi")
}

android {
    namespace = "mx.kevenloya.luneta.tele"
    compileSdk { version = release(37) { minorApiLevel = 2 } }
    defaultConfig {
        applicationId = "mx.kevenloya.luneta.movil"
        minSdk = 26
        targetSdk = 36
        versionCode = 7
        versionName = "0.9.7"
        ndk { abiFilters += listOf("arm64-v8a", "armeabi-v7a") }
    }
    // La firma de Luneta: con otra, el teléfono no acepta las actualizaciones. No va en el repositorio.
    val llave = file(System.getenv("LUNETA_LLAVE") ?: "firma/luneta-tele.jks")
    if (llave.exists()) signingConfigs.create("luneta") {
        storeFile = llave; storePassword = file("${llave.path}.clave").readText().trim(); keyAlias = "luneta"; keyPassword = storePassword
    }
    buildTypes {
        release {
            isMinifyEnabled = true; isShrinkResources = true
            proguardFiles(getDefaultProguardFile("proguard-android-optimize.txt"), "proguard-rules.pro")
            signingConfig = signingConfigs.findByName("luneta")
        }
    }
    compileOptions { sourceCompatibility = JavaVersion.VERSION_17; targetCompatibility = JavaVersion.VERSION_17 }
    // Lo que comparten la TV y el teléfono
    sourceSets["main"].java.directories.add("../comun/java"); sourceSets["main"].kotlin.directories.add("../comun/java"); sourceSets["main"].res.directories.add("../comun/res")
    sourceSets["test"].java.directories.add("../comun/pruebas"); sourceSets["test"].kotlin.directories.add("../comun/pruebas")
    buildFeatures { compose = true; buildConfig = true }
    testOptions { unitTests { isIncludeAndroidResources = true; all { it.maxHeapSize = "3g"; it.forkEvery = 1; it.systemProperty("robolectric.pixelCopyRenderMode", "hardware"); it.systemProperty("robolectric.dependency.repo.url", "https://maven-central.storage-download.googleapis.com/maven2"); it.systemProperty("roborazzi.test.record", "true"); it.systemProperty("robolectric.dependency.repo.id", "espejo") } } }
    lint { checkReleaseBuilds = false }
}

dependencies {
    val media = "1.9.0"
    implementation(platform("androidx.compose:compose-bom:2026.12.00"))
    implementation("androidx.compose.foundation:foundation")
    implementation("androidx.compose.ui:ui")
    implementation("androidx.compose.material:material-icons-extended:1.7.8")
    implementation("androidx.activity:activity-compose:1.13.1")
    implementation("androidx.core:core-ktx:1.20.0")
    implementation("androidx.media3:media3-exoplayer:$media")
    implementation("androidx.media3:media3-exoplayer-hls:$media")
    implementation("androidx.media3:media3-datasource-okhttp:$media")
    implementation("androidx.media3:media3-ui:$media")
    implementation("org.jellyfin.media3:media3-ffmpeg-decoder:$media+1")
    implementation("io.coil-kt.coil3:coil-compose:3.7.0")
    implementation("io.coil-kt.coil3:coil-network-okhttp:3.7.0")
    implementation("com.squareup.okhttp3:okhttp:5.5.1")
    implementation("org.jetbrains.kotlinx:kotlinx-serialization-json:1.13.0")
    implementation("com.google.zxing:core:3.6.0")
    implementation("com.google.crypto.tink:tink-android:1.24.0")
    implementation("androidx.camera:camera-camera2:1.7.0")
    implementation("androidx.camera:camera-lifecycle:1.7.0")
    implementation("androidx.camera:camera-view:1.7.0")
    testImplementation("junit:junit:4.13.2")
    testImplementation("org.robolectric:robolectric:4.18.1")
    testImplementation("androidx.media3:media3-test-utils-robolectric:$media")
    testImplementation("androidx.compose.ui:ui-test-junit4")
    testImplementation("io.github.takahirom.roborazzi:roborazzi:1.84.0")
    testImplementation("io.github.takahirom.roborazzi:roborazzi-compose:1.84.0")
    debugImplementation("androidx.compose.ui:ui-test-manifest")
}
