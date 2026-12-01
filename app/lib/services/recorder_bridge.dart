import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';

/// Live view of the native call-recorder service + permission/special-access helpers.
class RecorderBridge extends ChangeNotifier {
  static const _m = MethodChannel('hexylon/recorder');
  static const _e = EventChannel('hexylon/events');

  bool serviceRunning = false;
  String callState = 'idle'; // idle | ringing | offhook
  bool recording = false;
  String number = '';
  String direction = '';
  int startedAt = 0;
  String source = '';
  String error = '';
  bool autoRecord = true;
  bool helperAlive = false;
  Map<String, bool> permissions = {};
  String packageName = 'com.hexylon.call_recorder_app';

  final _saved = StreamController<void>.broadcast();
  Stream<void> get onSaved => _saved.stream;
  StreamSubscription? _sub;

  Future<void> init() async {
    _sub = _e.receiveBroadcastStream().listen(_onEvent, onError: (_) {});
    try { packageName = await _m.invokeMethod<String>('packageName') ?? packageName; } catch (_) {}
    await refresh();
    if (serviceRunning == false) await startService();
  }

  void _apply(Map m) {
    serviceRunning = m['serviceRunning'] == true;
    callState = (m['callState'] as String?) ?? 'idle';
    recording = m['recording'] == true;
    number = (m['number'] as String?) ?? '';
    direction = (m['direction'] as String?) ?? '';
    startedAt = (m['startedAt'] as num?)?.toInt() ?? 0;
    source = (m['source'] as String?) ?? '';
    error = (m['error'] as String?) ?? '';
    if (m['autoRecord'] != null) autoRecord = m['autoRecord'] == true;
  }

  void _onEvent(dynamic ev) {
    if (ev is! Map) return;
    _apply(ev);
    if (ev['type'] == 'recording_saved') _saved.add(null);
    notifyListeners();
  }

  Future<void> refresh() async {
    try {
      final m = await _m.invokeMapMethod<String, dynamic>('getState');
      if (m != null) _apply(m);
      await refreshPermissions(notify: false);
    } catch (_) {}
    notifyListeners();
  }

  Future<void> refreshPermissions({bool notify = true}) async {
    try {
      final m = await _m.invokeMapMethod<String, dynamic>('status');
      permissions = {for (final e in (m ?? {}).entries) e.key: e.value == true};
      helperAlive = (await _m.invokeMethod<bool>('helperAlive')) ?? false;
    } catch (_) {}
    if (notify) notifyListeners();
  }

  Future<void> startService() async { await _m.invokeMethod('startService'); await Future.delayed(const Duration(milliseconds: 600)); await refresh(); }
  Future<void> stopService() async { await _m.invokeMethod('stopService'); await Future.delayed(const Duration(milliseconds: 600)); await refresh(); }

  Future<void> setAutoRecord(bool v) async {
    autoRecord = v; notifyListeners();
    await _m.invokeMethod('setAutoRecord', {'value': v});
  }

  Future<void> toggleManual() async {
    if (recording && direction == 'manual') {
      await _m.invokeMethod('stopManual');
    } else {
      final started = await _m.invokeMethod<bool>('startManual');
      if (started == false) { await Future.delayed(const Duration(seconds: 1)); await _m.invokeMethod('startManual'); }
    }
  }

  Future<void> requestRuntime() async { await _m.invokeMethod('requestRuntimePermissions'); await refresh(); }
  Future<void> requestOne(String name) async { await _m.invokeMethod('requestOne', {'name': name}); await refreshPermissions(); }
  Future<void> requestBattery() => _m.invokeMethod('requestBattery');
  Future<bool> enableAccessibility() async => (await _m.invokeMethod<bool>('enableAccessibility')) ?? false;
  Future<void> requestScreeningRole() => _m.invokeMethod('requestScreeningRole');
  Future<void> requestExactAlarm() => _m.invokeMethod('requestExactAlarm');
  Future<void> openAppSettings() => _m.invokeMethod('openAppSettings');

  Future<String?> getPref(String k) => _m.invokeMethod<String>('getPref', {'key': k});
  Future<void> setPref(String k, String v) => _m.invokeMethod('setPref', {'key': k, 'value': v});

  @override
  void dispose() { _sub?.cancel(); _saved.close(); super.dispose(); }
}
