# Started by name via app_process from adb, so nothing references it.
-keep class com.hexylon.call_recorder_app.ShellHelper { *; }
-keep class com.hexylon.call_recorder_app.ShellHelper$* { *; }
-keepclassmembers class com.hexylon.call_recorder_app.ShellHelper { public static void main(java.lang.String[]); }
