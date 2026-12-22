#!/usr/bin/env node
// Cursor / Grok Build workspaceOpen hook: names the plugin folder to load for
// this workspace, which is the package or project kit this script sits in.
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

import { isMain } from './devops-main.mjs'

const MANIFEST = path.join('.cursor-plugin', 'plugin.json')
const HERE = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..')

/** The hook's answer; without a manifest in `dir` there is nothing to load. */
export function pluginPaths(dir = HERE) {
  return fs.existsSync(path.join(dir, MANIFEST)) ? { pluginPaths: [dir] } : {}
}

if (isMain(import.meta.url)) console.log(JSON.stringify(pluginPaths()))
