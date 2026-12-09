# অ্যান্ড্রয়েড স্টুডিও (Android Studio) দিয়ে অ্যাপ তৈরি করার নির্দেশিকা

এই অ্যাপটি (প্রত্যাশা ক্যাবল নেটওয়ার্ক) একটি আধুনিক প্রোগ্রেসিভ ওয়েব অ্যাপ (PWA) এবং সিঙ্গেল পেজ অ্যাপ (SPA)। অ্যান্ড্রয়েড স্টুডিওতে একটি অ্যান্ড্রয়েড অ্যাপ (APK / AAB) তৈরি করার জন্য আপনি **Android WebView** অথবা **Capacitor** ব্যবহার করতে পারেন। নিচে খুব সহজে WebView ব্যবহার করে অ্যাপ তৈরির পূর্ণাঙ্গ পদ্ধতি দেওয়া হলো:

---

### ধাপ ১: অ্যান্ড্রয়েড স্টুডিও প্রজেক্ট তৈরি করা
১. **Android Studio** ওপেন করুন এবং **New Project**-এ ক্লিক করুন।
২. **Empty Activity** (অথবা **Empty Views Activity**) সিলেক্ট করে **Next** দিন।
৩. প্রজেক্টের নাম দিন (যেমন: `ProtyashaCableNet`) এবং Package name দিন (যেমন: `com.protyasha.cablenetwork`)।
৪. Language হিসেবে **Java** অথবা **Kotlin** সিলেক্ট করুন এবং Minimum SDK হিসেবে কমপক্ষে `API 24 (Android 7.0)` বা তার বেশি সিলেক্ট করে **Finish** করুন।

---

### ধাপ ২: ইন্টারনেট পারমিশন যোগ করা (`AndroidManifest.xml`)
প্রজেক্টের `app/manifests/AndroidManifest.xml` ফাইলটি ওপেন করুন এবং `<application>` ট্যাগের ঠিক ওপরে নিচের ইন্টারনেট পারমিশনটি যুক্ত করুন:

```xml
<uses-permission android:name="android.permission.INTERNET" />
<uses-permission android:name="android.permission.ACCESS_NETWORK_STATE" />
```

---

### ধাপ ৩: ইউজার ইন্টারফেস লেআউট তৈরি করা (`activity_main.xml`)
`app/src/main/res/layout/activity_main.xml` ফাইলে গিয়ে পুরো স্ক্রিন জুড়ে একটি WebView যুক্ত করুন:

```xml
<?xml version="1.0" encoding="utf-8"?>
<androidx.constraintlayout.widget.ConstraintLayout 
    xmlns:android="http://schemas.android.com/apk/res/android"
    xmlns:app="http://schemas.android.com/apk/res-auto"
    android:layout_width="match_parent"
    android:layout_height="match_parent">

    <WebView
        android:id="@+id/webview"
        android:layout_width="match_parent"
        android:layout_height="match_parent"
        app:layout_constraintTop_toTopOf="parent"
        app:layout_constraintBottom_toBottomOf="parent"
        app:layout_constraintStart_toStartOf="parent"
        app:layout_constraintEnd_toEndOf="parent" />

</androidx.constraintlayout.widget.ConstraintLayout>
```

---

### ধাপ ৪: `MainActivity.java` (বা `MainActivity.kt`) কনফিগার করা
আপনার `MainActivity.java` ফাইলে WebView এনাবল করুন, JavaScript চালু করুন, ডোম স্টোরেজ (LocalStorage/IndexedDB) এবং ফাইল আপলোড সাপোর্ট চালু করুন:

```java
package com.protyasha.cablenetwork;

import android.os.Bundle;
import android.webkit.WebSettings;
import android.webkit.WebView;
import android.webkit.WebViewClient;
import android.webkit.WebChromeClient;
import androidx.appcompat.app.AppCompatActivity;

public class MainActivity extends AppCompatActivity {

    private WebView webView;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        setContentView(R.layout.activity_main);

        webView = findViewById(R.id.webview);
        WebSettings webSettings = webView.getSettings();
        
        // Essential Web App Settings for Android Studio
        webSettings.setJavaScriptEnabled(true);
        webSettings.setDomStorageEnabled(true);
        webSettings.setDatabaseEnabled(true);
        webSettings.setLoadWithOverviewMode(true);
        webSettings.setUseWideViewPort(true);
        webSettings.setSupportZoom(false);
        webSettings.setBuiltInZoomControls(false);
        webSettings.setMixedContentMode(WebSettings.MIXED_CONTENT_ALWAYS_ALLOW);

        webView.setWebViewClient(new WebViewClient());
        webView.setWebChromeClient(new WebChromeClient());

        // Load your live app URL (or load local assets from assets/index.html)
        webView.loadUrl("https://ais-pre-36ijijt7khqfvanfrhwj4k-652769984408.asia-southeast1.run.app");
    }

    // Handle Hardware Back Button
    @Override
    public void onBackPressed() {
        if (webView.canGoBack()) {
            webView.goBack();
        } else {
            super.onBackPressed();
        }
    }
}
```

---

### ধাপ ৫: APK বা App Bundle (AAB) তৈরি করা
১. অ্যান্ড্রয়েড স্টুডিওর টপ মেনু থেকে **Build > Build Bundle(s) / APK(s) > Build APK(s)** এ ক্লিক করুন।
২. বিল্ড শেষ হলে নোটিফিকেশন আসবে **"Locate"** -এ ক্লিক করে আপনার তৈরি করা `.apk` ফাইলটি পেয়ে যাবেন যা যেকোনো অ্যান্ড্রয়েড ফোনে ইনস্টল করতে পারবেন।
৩. গুগল প্লে স্টোরে আপলোড করার জন্য **Build > Generate Signed Bundle / APK** সিলেক্ট করে Keystore দিয়ে `.aab` ফাইল তৈরি করতে পারেন।
