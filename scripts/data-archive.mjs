import {
  backupData,
  verifyDataArchive,
  restoreDataArchive,
} from '../packages/infrastructure/src/data-archive.ts';

try {
  const [command, ...args] = process.argv.slice(2);
  const values = {};
  const extraRoots = [];
  let offlineConfirmed = false;
  for (let index = 0; index < args.length; index++) {
    const key = args[index];
    if (key === '--offline-confirmed') {
      offlineConfirmed = true;
      continue;
    }
    if (!['--home', '--destination', '--archive', '--layout', '--extra'].includes(key))
      throw Error('未知选项');
    const value = args[++index];
    if (!value || value.startsWith('--')) throw Error('缺少选项值');
    if (key === '--extra') {
      const split = value.indexOf('=');
      if (split < 1) throw Error('--extra 格式为 name=/absolute/path');
      extraRoots.push({ name: value.slice(0, split), path: value.slice(split + 1) });
    } else {
      if (key in values) throw Error('重复选项');
      values[key] = value;
    }
  }
  let result;
  if (command === 'backup' && values['--home'] && values['--destination'] && !values['--archive'])
    result = backupData({
      home: values['--home'],
      destination: values['--destination'],
      offlineConfirmed,
      layout: values['--layout'] ?? 'STANDALONE',
      extraRoots,
    });
  else if (
    command === 'verify' &&
    values['--archive'] &&
    Object.keys(values).length === 1 &&
    !extraRoots.length &&
    !offlineConfirmed
  ) {
    const manifest = verifyDataArchive(values['--archive']);
    result = { verified: true, files: manifest.files.length, layout: manifest.layout };
  } else if (
    command === 'restore' &&
    values['--archive'] &&
    values['--destination'] &&
    Object.keys(values).length === 2 &&
    !extraRoots.length &&
    !offlineConfirmed
  )
    result = restoreDataArchive(values['--archive'], values['--destination']);
  else
    throw Error(
      '用法: backup --home DIR --destination NEW_DIR --offline-confirmed [--layout LEGACY] [--extra name=DIR] | verify --archive DIR | restore --archive DIR --destination NEW_DIR',
    );
  console.log(JSON.stringify(result, null, 2));
} catch (error) {
  // Errors can contain database/configuration fragments; CLI reports a code without private content.
  console.error(
    JSON.stringify({
      error: typeof error?.code === 'string' ? error.code : 'DATA_ARCHIVE_FAILED',
      message: '数据维护未完成。请核对命令、退出应用、路径、数据完整性与目录锁；源数据未被替换。',
    }),
  );
  process.exitCode = 1;
}
