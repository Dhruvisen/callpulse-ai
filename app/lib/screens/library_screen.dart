import 'dart:async';

import 'package:flutter/material.dart';
import 'package:intl/intl.dart';
import 'package:provider/provider.dart';

import '../models/call_record.dart';
import '../services/call_repository.dart';
import '../services/recorder_bridge.dart';
import '../util/format.dart';
import 'player_sheet.dart';

const _green = Color(0xFF2ECC71);
const _blue = Color(0xFF4DA3FF);
const _red = Color(0xFFFF4D5E);

class LibraryScreen extends StatelessWidget {
  const LibraryScreen({super.key});

  @override
  Widget build(BuildContext context) {
    final repo = context.watch<CallRepository>();
    final items = _group(repo.visible);
    return RefreshIndicator(
      onRefresh: repo.reload,
      child: CustomScrollView(slivers: [
        const SliverToBoxAdapter(child: _Header()),
        const SliverToBoxAdapter(child: _RecordingBanner()),
        SliverToBoxAdapter(child: _Stats(repo)),
        SliverToBoxAdapter(child: _Filters(repo)),
        if (items.isEmpty)
          SliverFillRemaining(hasScrollBody: false, child: _Empty(hasAny: repo.all.isNotEmpty))
        else
          SliverPadding(
            padding: const EdgeInsets.fromLTRB(16, 4, 16, 24),
            sliver: SliverList.builder(
              itemCount: items.length,
              itemBuilder: (_, i) {
                final it = items[i];
                return it is String ? _DayLabel(it) : _Tile(it as CallRecord);
              },
            ),
          ),
      ]),
    );
  }

  /// Flat list of day labels and records ("Today", "Yesterday", "12 Nov 2026").
  static List<Object> _group(List<CallRecord> rows) {
    final out = <Object>[];
    String? last;
    final now = DateTime.now();
    for (final r in rows) {
      final d = r.timestamp;
      final diff = DateTime(now.year, now.month, now.day).difference(DateTime(d.year, d.month, d.day)).inDays;
      final label = diff == 0 ? 'Today' : diff == 1 ? 'Yesterday' : DateFormat('d MMM yyyy').format(d);
      if (label != last) { out.add(label); last = label; }
      out.add(r);
    }
    return out;
  }
}

/// Title + live status pill (Monitoring / REC with timer).
class _Header extends StatelessWidget {
  const _Header();
  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    return Padding(
      padding: const EdgeInsets.fromLTRB(20, 18, 20, 12),
      child: Row(children: [
        Container(
          width: 42, height: 42,
          decoration: BoxDecoration(color: cs.primary, borderRadius: BorderRadius.circular(13)),
          child: Icon(Icons.graphic_eq, color: cs.onPrimary),
        ),
        const SizedBox(width: 12),
        Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
          const Text('CallVault', style: TextStyle(fontSize: 22, fontWeight: FontWeight.w800, letterSpacing: -.3)),
          Text('Call recorder', style: TextStyle(fontSize: 12, color: cs.onSurfaceVariant)),
        ])),
        const _StatusPill(),
      ]),
    );
  }
}

class _StatusPill extends StatefulWidget {
  const _StatusPill();
  @override
  State<_StatusPill> createState() => _StatusPillState();
}

class _StatusPillState extends State<_StatusPill> with SingleTickerProviderStateMixin {
  late final AnimationController _pulse = AnimationController(vsync: this, duration: const Duration(milliseconds: 900))..repeat(reverse: true);
  Timer? _tick;
  @override
  void initState() {
    super.initState();
    _tick = Timer.periodic(const Duration(seconds: 1), (_) { if (mounted) setState(() {}); });
  }
  @override
  void dispose() { _tick?.cancel(); _pulse.dispose(); super.dispose(); }

  @override
  Widget build(BuildContext context) {
    final b = context.watch<RecorderBridge>();
    final rec = b.recording;
    final color = rec ? _red : b.serviceRunning ? _green : Colors.grey;
    final label = rec ? 'REC ${fmtDuration(_elapsed(b))}' : b.serviceRunning ? 'Monitoring' : 'Stopped';
    return Container(
      padding: const EdgeInsets.symmetric(horizontal: 12, vertical: 7),
      decoration: BoxDecoration(color: color.withValues(alpha: .14), borderRadius: BorderRadius.circular(30)),
      child: Row(mainAxisSize: MainAxisSize.min, children: [
        FadeTransition(
          opacity: rec ? Tween(begin: .25, end: 1.0).animate(_pulse) : const AlwaysStoppedAnimation(1),
          child: Container(width: 9, height: 9, decoration: BoxDecoration(color: color, shape: BoxShape.circle)),
        ),
        const SizedBox(width: 7),
        Text(label, style: TextStyle(color: color, fontWeight: FontWeight.w700, fontSize: 12.5,
            fontFeatures: const [FontFeature.tabularFigures()])),
      ]),
    );
  }
}

double _elapsed(RecorderBridge b) =>
    b.startedAt > 0 ? (DateTime.now().millisecondsSinceEpoch - b.startedAt) / 1000 : 0;

/// Big red banner shown only while a call is being recorded.
class _RecordingBanner extends StatefulWidget {
  const _RecordingBanner();
  @override
  State<_RecordingBanner> createState() => _RecordingBannerState();
}

class _RecordingBannerState extends State<_RecordingBanner> {
  Timer? _tick;
  @override
  void initState() {
    super.initState();
    _tick = Timer.periodic(const Duration(seconds: 1), (_) { if (mounted) setState(() {}); });
  }
  @override
  void dispose() { _tick?.cancel(); super.dispose(); }

  @override
  Widget build(BuildContext context) {
    final b = context.watch<RecorderBridge>();
    return AnimatedSize(
      duration: const Duration(milliseconds: 250),
      child: !b.recording
          ? const SizedBox(width: double.infinity)
          : Padding(
              padding: const EdgeInsets.fromLTRB(16, 0, 16, 12),
              child: Container(
                padding: const EdgeInsets.all(16),
                decoration: BoxDecoration(
                  borderRadius: BorderRadius.circular(18),
                  gradient: const LinearGradient(colors: [Color(0xFFFF4D5E), Color(0xFFD62839)]),
                ),
                child: Row(children: [
                  const CircleAvatar(backgroundColor: Colors.white24, child: Icon(Icons.mic, color: Colors.white)),
                  const SizedBox(width: 14),
                  Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                    const Text('Recording in progress', style: TextStyle(color: Colors.white, fontWeight: FontWeight.w800, fontSize: 16)),
                    Text(b.number.isEmpty ? 'This call is being recorded' : b.number,
                        style: const TextStyle(color: Colors.white70, fontSize: 13)),
                  ])),
                  Text(fmtDuration(_elapsed(b)), style: const TextStyle(color: Colors.white, fontSize: 24,
                      fontWeight: FontWeight.w300, fontFeatures: [FontFeature.tabularFigures()])),
                ]),
              ),
            ),
    );
  }
}

class _Stats extends StatelessWidget {
  const _Stats(this.repo);
  final CallRepository repo;
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.fromLTRB(16, 0, 16, 14),
        child: Row(children: [
          _StatCard(Icons.call, '${repo.all.length}', 'Calls', _blue),
          const SizedBox(width: 10),
          _StatCard(Icons.timer_outlined, fmtDuration(repo.totalSeconds), 'Talk time', _green),
          const SizedBox(width: 10),
          _StatCard(Icons.cloud_done_outlined, '${repo.sentCount}/${repo.all.length}', 'Synced', const Color(0xFFB57BFF)),
        ]),
      );
}

class _StatCard extends StatelessWidget {
  const _StatCard(this.icon, this.value, this.label, this.color);
  final IconData icon;
  final String value, label;
  final Color color;
  @override
  Widget build(BuildContext context) => Expanded(
        child: Card(child: Padding(
          padding: const EdgeInsets.all(14),
          child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
            Container(
              padding: const EdgeInsets.all(7),
              decoration: BoxDecoration(color: color.withValues(alpha: .16), borderRadius: BorderRadius.circular(10)),
              child: Icon(icon, size: 17, color: color),
            ),
            const SizedBox(height: 10),
            FittedBox(fit: BoxFit.scaleDown, child: Text(value, style: const TextStyle(fontSize: 20, fontWeight: FontWeight.w800))),
            Text(label, style: TextStyle(fontSize: 11.5, color: Theme.of(context).colorScheme.onSurfaceVariant)),
          ]),
        )),
      );
}

class _Filters extends StatelessWidget {
  const _Filters(this.repo);
  final CallRepository repo;
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.fromLTRB(16, 0, 16, 8),
        child: Column(children: [
          TextField(
            onChanged: repo.setQuery,
            decoration: const InputDecoration(hintText: 'Search name or number', prefixIcon: Icon(Icons.search)),
          ),
          const SizedBox(height: 10),
          Row(children: [
            for (final f in const ['all', 'incoming', 'outgoing'])
              Padding(
                padding: const EdgeInsets.only(right: 8),
                child: ChoiceChip(
                  showCheckmark: false,
                  label: Text('${f[0].toUpperCase()}${f.substring(1)}  ${repo.count(f)}'),
                  selected: repo.filter == f,
                  onSelected: (_) => repo.setFilter(f),
                ),
              ),
          ]),
        ]),
      );
}

class _DayLabel extends StatelessWidget {
  const _DayLabel(this.text);
  final String text;
  @override
  Widget build(BuildContext context) => Padding(
        padding: const EdgeInsets.fromLTRB(4, 14, 0, 8),
        child: Text(text.toUpperCase(), style: TextStyle(fontSize: 11.5, fontWeight: FontWeight.w700,
            letterSpacing: 1.1, color: Theme.of(context).colorScheme.onSurfaceVariant)),
      );
}

class _Tile extends StatelessWidget {
  const _Tile(this.r);
  final CallRecord r;

  String get _initials {
    final t = (r.contactName ?? '').trim();
    if (t.isEmpty) return '';
    final parts = t.split(RegExp(r'\s+')).where((e) => e.isNotEmpty).toList();
    return parts.take(2).map((e) => String.fromCharCode(e.runes.first).toUpperCase()).join();
  }

  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    final incoming = r.direction == 'incoming';
    final color = incoming ? _green : _blue;
    final (syncIcon, syncColor) = switch (r.uploadStatus) {
      'sent' => (Icons.cloud_done_outlined, _green),
      'file_missing' => (Icons.cloud_off_outlined, Colors.grey),
      _ => (Icons.cloud_upload_outlined, Colors.amber),
    };
    return Padding(
      padding: const EdgeInsets.only(bottom: 8),
      child: Card(
        clipBehavior: Clip.antiAlias,
        child: InkWell(
          onTap: () => showPlayerSheet(context, r),
          child: Padding(
            padding: const EdgeInsets.all(12),
            child: Row(children: [
              CircleAvatar(
                radius: 23,
                backgroundColor: color.withValues(alpha: .16),
                child: _initials.isEmpty
                    ? Icon(incoming ? Icons.call_received : Icons.call_made, color: color, size: 21)
                    : Text(_initials, style: TextStyle(color: color, fontWeight: FontWeight.w800)),
              ),
              const SizedBox(width: 12),
              Expanded(child: Column(crossAxisAlignment: CrossAxisAlignment.start, children: [
                Text(r.title, maxLines: 1, overflow: TextOverflow.ellipsis,
                    style: const TextStyle(fontWeight: FontWeight.w700, fontSize: 15.5)),
                const SizedBox(height: 3),
                Row(children: [
                  Icon(incoming ? Icons.south_west : Icons.north_east, size: 13, color: color),
                  const SizedBox(width: 4),
                  Text('${DateFormat('HH:mm').format(r.timestamp)} · ${fmtDuration(r.durationSeconds)} · ${fmtSize(r.fileSizeBytes)}',
                      style: TextStyle(fontSize: 12.5, color: cs.onSurfaceVariant)),
                ]),
              ])),
              Icon(syncIcon, size: 19, color: syncColor),
              const SizedBox(width: 8),
              Icon(r.audioFilePath == null ? Icons.cloud_done_outlined : Icons.play_circle_fill,
                  color: r.audioFilePath == null ? cs.onSurfaceVariant : cs.primary, size: 30),
            ]),
          ),
        ),
      ),
    );
  }
}

class _Empty extends StatelessWidget {
  const _Empty({required this.hasAny});
  final bool hasAny;
  @override
  Widget build(BuildContext context) {
    final cs = Theme.of(context).colorScheme;
    return Padding(
      padding: const EdgeInsets.all(32),
      child: Column(mainAxisAlignment: MainAxisAlignment.center, children: [
        CircleAvatar(radius: 38, backgroundColor: cs.primary.withValues(alpha: .12),
            child: Icon(hasAny ? Icons.search_off : Icons.mic_none, size: 36, color: cs.primary)),
        const SizedBox(height: 16),
        Text(hasAny ? 'No matching calls' : 'No recordings yet', style: const TextStyle(fontSize: 18, fontWeight: FontWeight.w700)),
        const SizedBox(height: 6),
        Text(hasAny ? 'Try a different search or filter.' : 'Calls are recorded automatically and appear here.',
            textAlign: TextAlign.center, style: TextStyle(color: cs.onSurfaceVariant)),
      ]),
    );
  }
}
