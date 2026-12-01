import 'dart:io';

import 'package:flutter/material.dart';
import 'package:just_audio/just_audio.dart';
import 'package:provider/provider.dart';
import 'package:share_plus/share_plus.dart';

import '../models/call_record.dart';
import '../services/call_repository.dart';
import '../util/format.dart';

Future<void> showPlayerSheet(BuildContext context, CallRecord r) => showModalBottomSheet(
      context: context,
      isScrollControlled: true,
      builder: (_) => ChangeNotifierProvider.value(
        value: context.read<CallRepository>(),
        child: PlayerSheet(record: r),
      ),
    );

class PlayerSheet extends StatefulWidget {
  const PlayerSheet({super.key, required this.record});
  final CallRecord record;
  @override
  State<PlayerSheet> createState() => _PlayerSheetState();
}

class _PlayerSheetState extends State<PlayerSheet> {
  final _player = AudioPlayer();
  double _speed = 1;
  String? _error;

  @override
  void initState() {
    super.initState();
    _load();
  }

  Future<void> _load() async {
    final path = widget.record.audioFilePath;
    try {
      if (path == null || !File(path).existsSync()) throw (path == null ? 'Audio was removed from this phone after upload' : 'Audio file is missing');
      await _player.setFilePath(path);
      _player.playerStateStream.listen((s) {
        if (s.processingState == ProcessingState.completed) {
          _player.pause(); _player.seek(Duration.zero);
        }
      });
    } catch (e) {
      if (mounted) setState(() => _error = '$e');
    }
  }

  @override
  void dispose() { _player.dispose(); super.dispose(); }

  Future<void> _share() async {
    final path = widget.record.audioFilePath;
    if (path == null || !File(path).existsSync()) return;
    await SharePlus.instance.share(ShareParams(files: [XFile(path)], text: 'Call with ${widget.record.title}'));
  }

  Future<void> _delete() async {
    final repo = context.read<CallRepository>();
    final nav = Navigator.of(context);
    final ok = await showDialog<bool>(
      context: context,
      builder: (c) => AlertDialog(
        title: const Text('Delete recording?'),
        content: const Text('The audio file and its log entry will be removed permanently.'),
        actions: [
          TextButton(onPressed: () => Navigator.pop(c, false), child: const Text('Cancel')),
          FilledButton(onPressed: () => Navigator.pop(c, true), child: const Text('Delete')),
        ],
      ),
    );
    if (ok == true) { await repo.delete(widget.record); nav.pop(); }
  }

  @override
  Widget build(BuildContext context) {
    final r = widget.record;
    final cs = Theme.of(context).colorScheme;
    return SafeArea(child: SingleChildScrollView(child: Padding(
      padding: const EdgeInsets.fromLTRB(20, 20, 20, 16),
      child: Column(mainAxisSize: MainAxisSize.min, crossAxisAlignment: CrossAxisAlignment.start, children: [
        Text(r.title, style: Theme.of(context).textTheme.titleLarge?.copyWith(fontWeight: FontWeight.w700)),
        const SizedBox(height: 4),
        Text([
          if (r.contactName != null && r.phoneNumber.isNotEmpty) r.phoneNumber,
          r.direction, fmtDate(r.timestamp), fmtSize(r.fileSizeBytes),
          if (r.audioSourceUsed != null) r.audioSourceUsed!,
        ].join(' · '), style: TextStyle(color: cs.onSurfaceVariant, fontSize: 12)),
        const SizedBox(height: 16),
        if (_error != null) Text(_error!, style: TextStyle(color: cs.error))
        else ...[
          StreamBuilder<Duration?>(
            stream: _player.durationStream,
            builder: (_, ds) {
              final total = ds.data ?? Duration(seconds: r.durationSeconds);
              return StreamBuilder<Duration>(
                stream: _player.positionStream,
                builder: (_, ps) {
                  final pos = ps.data ?? Duration.zero;
                  final max = total.inMilliseconds.toDouble().clamp(1, double.infinity).toDouble();
                  return Column(children: [
                    Slider(
                      value: pos.inMilliseconds.toDouble().clamp(0, max).toDouble(),
                      max: max,
                      onChanged: (v) => _player.seek(Duration(milliseconds: v.round())),
                    ),
                    Padding(
                      padding: const EdgeInsets.symmetric(horizontal: 16),
                      child: Row(mainAxisAlignment: MainAxisAlignment.spaceBetween, children: [
                        Text(fmtDuration(pos.inSeconds)), Text(fmtDuration(total.inSeconds)),
                      ]),
                    ),
                  ]);
                },
              );
            },
          ),
          Row(mainAxisAlignment: MainAxisAlignment.center, children: [
            IconButton(iconSize: 30, icon: const Icon(Icons.replay_10),
                onPressed: () => _player.seek(_player.position - const Duration(seconds: 10))),
            StreamBuilder<PlayerState>(
              stream: _player.playerStateStream,
              builder: (_, s) {
                final playing = s.data?.playing ?? false;
                return IconButton.filled(
                  iconSize: 38,
                  icon: Icon(playing ? Icons.pause : Icons.play_arrow),
                  onPressed: () => playing ? _player.pause() : _player.play(),
                );
              },
            ),
            IconButton(iconSize: 30, icon: const Icon(Icons.forward_10),
                onPressed: () => _player.seek(_player.position + const Duration(seconds: 10))),
          ]),
          const SizedBox(height: 8),
          Wrap(alignment: WrapAlignment.center, spacing: 6, runSpacing: 4, children: [
            for (final s in const [0.75, 1.0, 1.25, 1.5, 2.0])
              ChoiceChip(
                label: Text('${s}x'),
                selected: _speed == s,
                onSelected: (_) { setState(() => _speed = s); _player.setSpeed(s); },
              ),
          ]),
        ],
        const SizedBox(height: 12),
        Row(children: [
          Expanded(child: OutlinedButton.icon(onPressed: _share, icon: const Icon(Icons.ios_share), label: const Text('Share'))),
          const SizedBox(width: 10),
          Expanded(child: OutlinedButton.icon(
            onPressed: _delete,
            style: OutlinedButton.styleFrom(foregroundColor: cs.error),
            icon: const Icon(Icons.delete_outline), label: const Text('Delete'))),
        ]),
      ]),
    )));
  }
}
