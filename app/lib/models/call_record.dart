class CallRecord {
  final int id;
  final String phoneNumber;
  final String? contactName;
  final String direction; // incoming | outgoing | manual
  final DateTime timestamp;
  final int durationSeconds;
  final String? audioFilePath;
  final String? audioSourceUsed;
  final int fileSizeBytes;
  final String uploadStatus; // pending | sent | file_missing

  const CallRecord({
    required this.id,
    required this.phoneNumber,
    required this.contactName,
    required this.direction,
    required this.timestamp,
    required this.durationSeconds,
    required this.audioFilePath,
    required this.audioSourceUsed,
    required this.fileSizeBytes,
    this.uploadStatus = 'pending',
  });

  factory CallRecord.fromMap(Map<String, Object?> m) => CallRecord(
        id: m['id'] as int,
        phoneNumber: (m['phoneNumber'] as String?) ?? '',
        contactName: m['contactName'] as String?,
        direction: (m['direction'] as String?) ?? 'incoming',
        timestamp: DateTime.fromMillisecondsSinceEpoch((m['timestamp'] as int?) ?? 0),
        durationSeconds: (m['durationSeconds'] as int?) ?? 0,
        audioFilePath: m['audioFilePath'] as String?,
        audioSourceUsed: m['audioSourceUsed'] as String?,
        fileSizeBytes: (m['fileSizeBytes'] as int?) ?? 0,
        uploadStatus: (m['uploadStatus'] as String?) ?? 'pending',
      );

  String get title {
    if (contactName != null && contactName!.isNotEmpty) return contactName!;
    if (phoneNumber.isNotEmpty) return phoneNumber;
    return direction == 'manual' ? 'Manual recording' : 'Unknown number';
  }
}
