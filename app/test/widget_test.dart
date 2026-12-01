import 'package:call_recorder_app/models/call_record.dart';
import 'package:call_recorder_app/util/format.dart';
import 'package:flutter_test/flutter_test.dart';

void main() {
  test('formatting helpers', () {
    expect(fmtDuration(65), '01:05');
    expect(fmtDuration(3725), '1:02:05');
    expect(fmtSize(2048), '2.0 KB');
  });

  test('CallRecord title falls back sensibly', () {
    final r = CallRecord.fromMap({'id': 1, 'direction': 'manual', 'timestamp': 0});
    expect(r.title, 'Manual recording');
  });
}
