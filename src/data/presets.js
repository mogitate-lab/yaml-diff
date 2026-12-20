export const PRESETS = [
  {
    id: 'killer',
    label: '11-Entry Killer Sample',
    description: 'Every single entry splits across the four real parsers.',
    yaml: `country: NO
confirm: y
backup_time: 12:30
file_mode: 0644
octal_v12: 0o644
month: 08
batch_size: 1_000
timeout_ms: 1e5
release_date: 2026-12-20
snowflake_id: 9007199254740993
on:
  push: true`
  },
  {
    id: 'dates-times',
    label: 'Dates & Times',
    description: 'Sexagesimal minutes, ISO dates, and UTC timestamps.',
    yaml: `backup_time: 12:30
duration: 01:02:03
release_date: 2026-12-20
deployed_at: 2026-12-20T10:00:00Z
quoted_date: "2026-12-20"`
  },
  {
    id: 'octals-numbers',
    label: 'Octals & Numbers',
    description: 'Leading zeros, underscores, scientific notation, and special floats.',
    yaml: `chmod_legacy: 0644
chmod_v12: 0o644
zip_code: 01234
month_num: 08
underscore: 1_000
sci_int: 1e5
sci_float: 1.0e5
neg_zero: -0
infinity_val: .inf`
  },
  {
    id: 'merge-dup',
    label: 'Merge & Duplicate Keys',
    description: 'YAML merge keys (<<:) and duplicate mapping keys.',
    yaml: `base: &base
  x: 1
  y: 2
child:
  <<: *base
  y: 3
dup_key: first
dup_key: second`
  },
  {
    id: 'big-ints',
    label: 'Big Integers & Keys',
    description: '64-bit IDs beyond JS MAX_SAFE_INTEGER and coerced mapping keys.',
    yaml: `snowflake_id: 9007199254740993
uint64_edge: 9223372036854775808
hex_u32: 0xFFFFFFFF
no: Norway
1.0: release
on:
  push: true`
  }
];
