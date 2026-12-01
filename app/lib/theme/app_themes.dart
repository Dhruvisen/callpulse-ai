import 'package:flutter/material.dart';

import '../services/recorder_bridge.dart';

class AppThemeSpec {
  final String id, name, blurb;
  final Brightness brightness;
  final Color seed, background, surface;
  const AppThemeSpec(this.id, this.name, this.blurb, this.brightness, this.seed, this.background, this.surface);
}

const appThemes = <AppThemeSpec>[
  AppThemeSpec('midnight', 'Midnight', 'Deep navy with electric indigo', Brightness.dark,
      Color(0xFF6C7BFF), Color(0xFF0B0E1A), Color(0xFF151A2E)),
  AppThemeSpec('daylight', 'Daylight', 'Clean white with ocean blue', Brightness.light,
      Color(0xFF1B6EF3), Color(0xFFF5F7FB), Color(0xFFFFFFFF)),
  AppThemeSpec('aurora', 'Aurora', 'Dark forest with neon teal', Brightness.dark,
      Color(0xFF1DE9B6), Color(0xFF07130F), Color(0xFF10231D)),
  AppThemeSpec('sunset', 'Sunset', 'Warm cream with coral', Brightness.light,
      Color(0xFFFF6B4A), Color(0xFFFFF6EF), Color(0xFFFFFFFF)),
  AppThemeSpec('amoled', 'AMOLED', 'True black, crimson accent', Brightness.dark,
      Color(0xFFFF3B5C), Color(0xFF000000), Color(0xFF111111)),
];

const _cornerRadius = 18.0;

class ThemeController extends ChangeNotifier {
  ThemeController(this._bridge);
  final RecorderBridge _bridge;

  String themeId = 'midnight';

  AppThemeSpec get spec => appThemes.firstWhere((t) => t.id == themeId, orElse: () => appThemes.first);

  Future<void> load() async {
    try {
      themeId = await _bridge.getPref('theme') ?? themeId;
    } catch (_) {}
    notifyListeners();
  }

  void setTheme(String id) { themeId = id; notifyListeners(); _bridge.setPref('theme', id); }

  ThemeData build() => buildTheme(spec, _cornerRadius);

  static ThemeData buildTheme(AppThemeSpec s, double r) {
    final scheme = ColorScheme.fromSeed(
      seedColor: s.seed, brightness: s.brightness,
    ).copyWith(surface: s.surface, primary: s.seed,
        onPrimary: ThemeData.estimateBrightnessForColor(s.seed) == Brightness.dark ? Colors.white : Colors.black);
    final shape = RoundedRectangleBorder(borderRadius: BorderRadius.circular(r));
    return ThemeData(
      useMaterial3: true,
      colorScheme: scheme,
      scaffoldBackgroundColor: s.background,
      appBarTheme: AppBarTheme(backgroundColor: s.background, surfaceTintColor: Colors.transparent, elevation: 0,
          titleTextStyle: TextStyle(fontSize: 22, fontWeight: FontWeight.w700, color: scheme.onSurface)),
      cardTheme: CardThemeData(color: s.surface, elevation: 0, margin: EdgeInsets.zero, shape: shape),
      navigationBarTheme: NavigationBarThemeData(backgroundColor: s.surface, indicatorColor: s.seed.withValues(alpha: .22)),
      filledButtonTheme: FilledButtonThemeData(style: FilledButton.styleFrom(shape: shape, minimumSize: const Size(0, 48))),
      outlinedButtonTheme: OutlinedButtonThemeData(style: OutlinedButton.styleFrom(shape: shape, minimumSize: const Size(0, 44))),
      inputDecorationTheme: InputDecorationTheme(
        filled: true, fillColor: s.surface,
        border: OutlineInputBorder(borderRadius: BorderRadius.circular(r), borderSide: BorderSide.none),
      ),
      chipTheme: ChipThemeData(shape: RoundedRectangleBorder(borderRadius: BorderRadius.circular(r)), side: BorderSide.none),
      bottomSheetTheme: BottomSheetThemeData(backgroundColor: s.surface, shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.vertical(top: Radius.circular(r + 6)))),
    );
  }
}
