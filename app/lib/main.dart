import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import 'screens/home_shell.dart';
import 'services/call_repository.dart';
import 'services/recorder_bridge.dart';
import 'theme/app_themes.dart';

Future<void> main() async {
  WidgetsFlutterBinding.ensureInitialized();
  final bridge = RecorderBridge();
  final repo = CallRepository();
  final theme = ThemeController(bridge);
  await theme.load();
  runApp(MultiProvider(
    providers: [
      ChangeNotifierProvider.value(value: bridge),
      ChangeNotifierProvider.value(value: repo),
      ChangeNotifierProvider.value(value: theme),
    ],
    child: const CallVaultApp(),
  ));
  // Don't block first frame on native startup.
  bridge.init();
  repo.reload();
  bridge.onSaved.listen((_) => repo.reload());
}

class CallVaultApp extends StatelessWidget {
  const CallVaultApp({super.key});
  @override
  Widget build(BuildContext context) {
    final t = context.watch<ThemeController>();
    return MaterialApp(
      title: 'CallVault',
      debugShowCheckedModeBanner: false,
      theme: t.build(),
      home: const HomeShell(),
    );
  }
}
