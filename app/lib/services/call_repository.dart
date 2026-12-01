import 'dart:io';

import 'package:flutter/foundation.dart';
import 'package:path/path.dart' as p;
import 'package:sqflite/sqflite.dart';

import '../models/call_record.dart';

/// Reads/deletes rows in calls.db — the same file the native service writes to.
class CallRepository extends ChangeNotifier {
  static const _create = '''CREATE TABLE IF NOT EXISTS calls (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    phoneNumber TEXT NOT NULL DEFAULT '',
    contactName TEXT,
    direction TEXT NOT NULL,
    timestamp INTEGER NOT NULL,
    durationSeconds INTEGER NOT NULL DEFAULT 0,
    audioFilePath TEXT,
    audioSourceUsed TEXT,
    fileSizeBytes INTEGER NOT NULL DEFAULT 0,
    uploadStatus TEXT NOT NULL DEFAULT 'pending')''';

  Database? _db;
  List<CallRecord> all = [];
  String query = '';
  String filter = 'all'; // all | incoming | outgoing | manual

  Future<Database> _open() async => _db ??= await openDatabase(
        p.join(await getDatabasesPath(), 'calls.db'),
        version: 3,
        onCreate: (db, _) => db.execute(_create),
        onUpgrade: (db, o, n) async {
          if (o < 2) await db.execute('ALTER TABLE calls ADD COLUMN uploaded INTEGER NOT NULL DEFAULT 0');
          if (o < 3) {
            await db.execute('ALTER TABLE calls RENAME TO calls_old');
            await db.execute(_create);
            await db.execute('''INSERT INTO calls (id, phoneNumber, contactName, direction, timestamp, durationSeconds,
                audioFilePath, audioSourceUsed, fileSizeBytes, uploadStatus)
                SELECT id, phoneNumber, contactName, direction, timestamp, durationSeconds, audioFilePath,
                audioSourceUsed, fileSizeBytes,
                CASE uploaded WHEN 1 THEN 'sent' WHEN 2 THEN 'file_missing' ELSE 'pending' END FROM calls_old''');
            await db.execute('DROP TABLE calls_old');
          }
        },
        onConfigure: (db) async {
          await db.rawQuery('PRAGMA journal_mode=WAL');
        },
      );

  Future<void> reload() async {
    final db = await _open();
    final rows = await db.query('calls', orderBy: 'timestamp DESC');
    all = rows.map(CallRecord.fromMap).toList();
    notifyListeners();
  }

  void setQuery(String q) { query = q; notifyListeners(); }
  void setFilter(String f) { filter = f; notifyListeners(); }

  List<CallRecord> get visible {
    final q = query.trim().toLowerCase();
    return all.where((r) {
      if (filter != 'all' && r.direction != filter) return false;
      if (q.isEmpty) return true;
      return r.phoneNumber.toLowerCase().contains(q) ||
          (r.contactName ?? '').toLowerCase().contains(q);
    }).toList();
  }

  int count(String dir) => dir == 'all' ? all.length : all.where((r) => r.direction == dir).length;
  int get sentCount => all.where((r) => r.uploadStatus == 'sent').length;
  int get totalSeconds => all.fold(0, (a, r) => a + r.durationSeconds);
  int get totalBytes => all.fold(0, (a, r) => a + r.fileSizeBytes);
  int get todayCount {
    final n = DateTime.now();
    return all.where((r) => r.timestamp.year == n.year && r.timestamp.month == n.month && r.timestamp.day == n.day).length;
  }

  Future<void> delete(CallRecord r) async {
    final db = await _open();
    await db.delete('calls', where: 'id = ?', whereArgs: [r.id]);
    final path = r.audioFilePath;
    if (path != null) {
      try { final f = File(path); if (await f.exists()) await f.delete(); } catch (_) {}
    }
    await reload();
  }
}
