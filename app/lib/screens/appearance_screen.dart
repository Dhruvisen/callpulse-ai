import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../services/recorder_bridge.dart';
import '../theme/app_themes.dart';

class AppearanceScreen extends StatelessWidget {
  const AppearanceScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final t = context.watch<ThemeController>();
    return ListView(padding: const EdgeInsets.all(16), children: [
      Text('Appearance', style: Theme.of(context).textTheme.headlineMedium?.copyWith(fontWeight: FontWeight.w800)),
      const SizedBox(height: 4),
      Text('Saved automatically', style: TextStyle(color: Theme.of(context).colorScheme.onSurfaceVariant)),
      const SizedBox(height: 16),
      const _AnnounceToggle(),
      const SizedBox(height: 16),
      for (final s in appThemes)
        Padding(
          padding: const EdgeInsets.only(bottom: 10),
          child: InkWell(
            borderRadius: BorderRadius.circular(18),
            onTap: () => t.setTheme(s.id),
            child: Container(
              padding: const EdgeInsets.all(14),
              decoration: BoxDecoration(
                color: s.background,
                borderRadius: BorderRadius.circular(18),
                border: Border.all(
                    color: t.themeId == s.id ? s.seed : Colors.white12, width: t.themeId == s.id ? 2.5 : 1),
              ),
              child: Row(children: [
                Container(width: 44, height: 44, decoration: BoxDecoration(color: s.surface, borderRadius: BorderRadius.circular(12)),
                    child: Icon(Icons.graphic_eq, color: s.seed)),
                const SizedBox(width: 14),
                Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                  Text(s.name, style: TextStyle(fontWeight: FontWeight.w700, fontSize: 16,
                      color: s.brightness == Brightness.dark ? Colors.white : Colors.black87)),
                  Text(s.blurb, style: TextStyle(fontSize: 12,
                      color: s.brightness == Brightness.dark ? Colors.white60 : Colors.black54)),
                ])),
                if (t.themeId == s.id) Icon(Icons.check_circle, color: s.seed),
              ]),
            ),
          ),
        ),
    ]);
  }
}

/// Turns the spoken "This call is being recorded" announcement on or off (default on).
class _AnnounceToggle extends StatefulWidget {
  const _AnnounceToggle();
  @override
  State<_AnnounceToggle> createState() => _AnnounceToggleState();
}

class _AnnounceToggleState extends State<_AnnounceToggle> {
  bool _on = true;
  @override
  void initState() {
    super.initState();
    context.read<RecorderBridge>().getPref('announce').then((v) { if (mounted) setState(() => _on = v != '0'); });
  }

  @override
  Widget build(BuildContext context) => Card(
        child: SwitchListTile(
          secondary: const Icon(Icons.record_voice_over_outlined),
          title: const Text('Announce recording'),
          subtitle: const Text('Says "This call is being recorded" when a call connects'),
          value: _on,
          onChanged: (v) {
            setState(() => _on = v);
            context.read<RecorderBridge>().setPref('announce', v ? '1' : '0');
          },
        ),
      );
}
