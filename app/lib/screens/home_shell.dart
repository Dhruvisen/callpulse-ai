import 'dart:async';

import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../services/recorder_bridge.dart';
import 'appearance_screen.dart';
import 'library_screen.dart';

class HomeShell extends StatefulWidget {
  const HomeShell({super.key});
  @override
  State<HomeShell> createState() => _HomeShellState();
}

class _HomeShellState extends State<HomeShell> with WidgetsBindingObserver {
  int _i = 0;
  Completer<void>? _resumed;

  static const _runtime = [
    'RECORD_AUDIO', 'READ_PHONE_STATE', 'READ_PHONE_NUMBERS',
    'READ_CALL_LOG', 'READ_CONTACTS', 'POST_NOTIFICATIONS',
  ];

  @override
  void initState() {
    super.initState();
    WidgetsBinding.instance.addObserver(this);
    WidgetsBinding.instance.addPostFrameCallback((_) => _askPermissions());
  }

  @override
  void dispose() { WidgetsBinding.instance.removeObserver(this); super.dispose(); }

  @override
  void didChangeAppLifecycleState(AppLifecycleState s) {
    if (s == AppLifecycleState.resumed) { _resumed?.complete(); _resumed = null; }
  }

  /// Waits until the user returns from a system screen/dialog that left the app.
  Future<void> _afterSystemScreen(Future<void> Function() open) async {
    _resumed = Completer<void>();
    await open();
    await _resumed!.future.timeout(const Duration(seconds: 60), onTimeout: () {});
  }

  /// Standard system popups over the main screen, one permission at a time.
  Future<void> _askPermissions() async {
    final b = context.read<RecorderBridge>();
    await b.refreshPermissions();
    for (final k in _runtime) {
      if (b.permissions.containsKey(k) && !(b.permissions[k] ?? false)) await b.requestOne(k);
    }
    await b.refresh();
    if (!(b.serviceRunning)) await b.startService();
    if (await b.getPref('special_asked') == '1') return; // special access: ask once only
    await b.setPref('special_asked', '1');
    if (!(b.permissions['battery'] ?? true)) await _afterSystemScreen(b.requestBattery);
    if (!(b.permissions['accessibility'] ?? true)) await b.enableAccessibility();
    if (!(b.permissions['screening'] ?? true)) await _afterSystemScreen(b.requestScreeningRole);
    await b.refresh();
  }

  static const _pages = [LibraryScreen(), AppearanceScreen()];

  @override
  Widget build(BuildContext context) => Scaffold(
        body: SafeArea(child: IndexedStack(index: _i, children: _pages)),
        bottomNavigationBar: NavigationBar(
          selectedIndex: _i,
          onDestinationSelected: (v) => setState(() => _i = v),
          destinations: const [
            NavigationDestination(icon: Icon(Icons.library_music_outlined), selectedIcon: Icon(Icons.library_music), label: 'Library'),
            NavigationDestination(icon: Icon(Icons.palette_outlined), selectedIcon: Icon(Icons.palette), label: 'Look'),
          ],
        ),
      );
}
