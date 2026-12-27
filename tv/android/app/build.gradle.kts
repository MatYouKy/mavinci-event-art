plugins {
    id("com.android.application")
    id("org.jetbrains.kotlin.android")
}

android {
    namespace = "pl.mavinci.ekran"
    compileSdk = 34

    defaultConfig {
        applicationId = "pl.mavinci.ekran"
        minSdk = 24
        targetSdk = 34
        versionCode = 1
        versionName = "1.0"
        // Adres strony ekranu — do testów można podmienić (np. adres podglądu).
        buildConfigField("String", "SCREEN_URL", "\"https://mavinci.pl/ekran\"")
    }

    buildFeatures { buildConfig = true }

    buildTypes {
        release {
            isMinifyEnabled = false
            // Podpis kluczem debug — do instalacji na własnych telewizorach (nie do sklepu Google Play).
            signingConfig = signingConfigs.getByName("debug")
        }
    }
    compileOptions {
        sourceCompatibility = JavaVersion.VERSION_17
        targetCompatibility = JavaVersion.VERSION_17
    }
    kotlinOptions { jvmTarget = "17" }
}

dependencies {
    implementation("androidx.core:core-ktx:1.13.1")
}
