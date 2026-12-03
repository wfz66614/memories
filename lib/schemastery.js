/**
 * schemastery 探测：插件是 link 到 profile 的目录，模块解析不会走到 profile 的 node_modules。
 *
 * 依次尝试：
 *   1. 插件自身位置（插件被复制进 profile 时可用）
 *   2. DSH_PROFILE_DIR/node_modules
 *   3. ~/.dsh/profiles/<DSH_PROFILE>/node_modules
 *   4. 扫 ~/.dsh/profiles/* 下的 node_modules
 *
 * 都找不到就返回 undefined：Config 不导出，插件照常工作，只是设置页不显示可编辑项。
 */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const NAMES = ['@deepseek-ai/schemastery', 'schemastery'];

function usable(mod) {
  return Boolean(mod) && typeof mod.object === 'function' && typeof mod.string === 'function';
}

function tryRequireFrom(anchorFile, name) {
  try {
    const req = createRequire(anchorFile);
    const mod = req(name);
    return usable(mod) ? mod : undefined;
  } catch {
    return undefined;
  }
}

/** 从一个目录开始找（createRequire 会沿 node_modules 向上走）。 */
function tryFromDir(dir) {
  if (!dir) return undefined;
  try {
    if (!fs.existsSync(dir)) return undefined;
  } catch {
    return undefined;
  }
  const anchor = path.join(dir, '__anchor.js');
  for (const name of NAMES) {
    const found = tryRequireFrom(anchor, name);
    if (found) return found;
  }
  return undefined;
}

export function loadSchemastery() {
  // 1) 插件自身位置
  try {
    const selfAnchor = new URL('./__anchor.js', import.meta.url).pathname;
    const normalized = process.platform === 'win32' ? selfAnchor.replace(/^\//, '') : selfAnchor;
    for (const name of NAMES) {
      const found = tryRequireFrom(normalized, name);
      if (found) return found;
    }
  } catch {}

  // 2) DSH_PROFILE_DIR
  const profileDir = process.env.DSH_PROFILE_DIR;
  if (profileDir) {
    const found = tryFromDir(path.join(profileDir, 'node_modules'));
    if (found) return found;
  }

  // 3) 按 profile 名
  const profile = process.env.DSH_PROFILE;
  if (profile) {
    const found = tryFromDir(path.join(os.homedir(), '.dsh', 'profiles', profile, 'node_modules'));
    if (found) return found;
  }

  // 4) 扫 profiles
  try {
    const root = path.join(os.homedir(), '.dsh', 'profiles');
    for (const name of fs.readdirSync(root)) {
      const found = tryFromDir(path.join(root, name, 'node_modules'));
      if (found) return found;
    }
  } catch {}

  return undefined;
}
