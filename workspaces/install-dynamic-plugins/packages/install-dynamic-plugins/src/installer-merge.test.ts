/*
 * Copyright Red Hat, Inc.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 *     http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 */
import * as fs from 'node:fs/promises';
import * as os from 'node:os';
import * as path from 'node:path';
import { stringify } from 'yaml';
import type { OciImageCache } from './image-cache';
import { loadAllPlugins } from './installer';
import { isPluginDisabled, type PluginSpec, PullPolicy } from './types';

const image = 'oci://registry.example.com/foo';
const basePackage = `${image}@sha256:abc!foo`;
const key = `${image}:!foo`;
const ref = 'ref://foo';
const inherit = `${image}:{{inherit}}`;

describe('loading default refs and OCI inherit overrides', () => {
  let dir: string;
  let getPluginPaths: jest.Mock<Promise<string[]>, [string]>;

  beforeEach(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'installer-merge-test-'));
    getPluginPaths = jest.fn().mockResolvedValue(['foo']);
  });

  afterEach(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  async function load(include: PluginSpec[], main: PluginSpec[]) {
    await fs.writeFile(
      path.join(dir, 'include.yaml'),
      stringify({ plugins: include }),
    );
    return loadAllPlugins(
      { includes: ['include.yaml'], plugins: main },
      path.join(dir, 'main.yaml'),
      dir,
      null,
      { getPluginPaths } as unknown as OciImageCache,
    );
  }

  it.each([false, true])(
    'combines the pair with user fields winning (user first: %s)',
    async userFirst => {
      const defaults: PluginSpec = {
        package: ref,
        enabled: true,
        forceDownload: true,
        pullPolicy: PullPolicy.ALWAYS,
        pluginConfig: { defaults: true, conflict: 'default' },
      };
      const user: PluginSpec = {
        package: inherit,
        pullPolicy: PullPolicy.IF_NOT_PRESENT,
        pluginConfig: { conflict: 'user' },
      };
      const plugins = await load(
        [{ package: basePackage }],
        userFirst ? [user, defaults] : [defaults, user],
      );
      expect(Object.keys(plugins)).toEqual([key]);
      expect(plugins[key]).toMatchObject({
        package: basePackage,
        version: 'sha256:abc',
        last_modified_level: 1,
        enabled: true,
        forceDownload: true,
        pullPolicy: PullPolicy.IF_NOT_PRESENT,
        pluginConfig: { conflict: 'user' },
      });
      expect(plugins[key]?.pluginConfig).toEqual({ conflict: 'user' });
    },
  );

  it.each([false, true])(
    'filters a user-disabled image and its ref without inspection (user first: %s)',
    async userFirst => {
      const defaults = { package: ref, enabled: true };
      const user = { package: inherit, disabled: true };
      const plugins = await load(
        [{ package: `${image}:1.0` }],
        userFirst ? [user, defaults] : [defaults, user],
      );
      expect(plugins).toEqual({});
      expect(getPluginPaths).not.toHaveBeenCalled();
    },
  );

  it('re-enables a disabled default with the user enabled field', async () => {
    const plugins = await load(
      [{ package: `${image}:1.0`, disabled: true }],
      [
        { package: ref, disabled: true },
        { package: inherit, enabled: true },
      ],
    );
    expect(Object.keys(plugins)).toEqual([key]);
    expect(plugins[key]?.enabled).toBe(true);
    expect(plugins[key]?.disabled).toBeUndefined();
    expect(isPluginDisabled(plugins[key]!)).toBe(false);
    expect(getPluginPaths).toHaveBeenCalledTimes(1);
  });

  it('retains default config and re-enables with disabled: false', async () => {
    const plugins = await load(
      [{ package: basePackage }],
      [
        { package: ref, enabled: false, pluginConfig: { fromDefault: true } },
        { package: inherit, disabled: false },
      ],
    );
    expect(Object.keys(plugins)).toEqual([key]);
    expect(plugins[key]?.pluginConfig).toEqual({ fromDefault: true });
    expect(plugins[key]?.enabled).toBeUndefined();
    expect(plugins[key]?.disabled).toBe(false);
    expect(isPluginDisabled(plugins[key]!)).toBe(false);
  });

  it('honors enabled when an override contains both activation fields', async () => {
    const plugins = await load(
      [{ package: basePackage }],
      [
        { package: ref, disabled: true },
        { package: inherit, enabled: true, disabled: true },
      ],
    );
    expect(plugins[key]?.enabled).toBe(true);
    expect(isPluginDisabled(plugins[key]!)).toBe(false);
  });

  it('retains a disabled default when the user omits activation fields', async () => {
    const plugins = await load(
      [{ package: `${image}:1.0` }],
      [
        { package: ref, enabled: false },
        { package: inherit, forceDownload: true },
      ],
    );
    expect(plugins).toEqual({});
    expect(getPluginPaths).not.toHaveBeenCalled();
  });

  it.each([
    [{ enabled: false }, { enabled: 'true' }],
    [{ disabled: true }, { disabled: 'false' }],
  ])(
    'does not let an invalid user activation value replace a valid default',
    async (defaults, user) => {
      const plugins = await load(
        [{ package: `${image}:1.0` }],
        [
          { package: ref, ...defaults } as PluginSpec,
          { package: inherit, ...user } as unknown as PluginSpec,
        ],
      );
      expect(plugins).toEqual({});
      expect(getPluginPaths).not.toHaveBeenCalled();
    },
  );

  it('keeps an unrelated same-level OCI duplicate as an error', async () => {
    await expect(
      load(
        [{ package: basePackage }],
        [
          { package: ref },
          { package: inherit },
          { package: 'oci://registry.example.com/other:1!other' },
          { package: 'oci://registry.example.com/other:2!other' },
        ],
      ),
    ).rejects.toThrow(/Duplicate OCI plugin configuration/);
  });

  it('keeps duplicate refs as an error', async () => {
    await expect(
      load(
        [{ package: basePackage }],
        [{ package: ref }, { package: ref }, { package: inherit }],
      ),
    ).rejects.toThrow(/Duplicate plugin configuration/);
  });

  it('keeps duplicate inherit entries as an error', async () => {
    await expect(
      load(
        [{ package: basePackage }],
        [{ package: ref }, { package: inherit }, { package: inherit }],
      ),
    ).rejects.toThrow(/Duplicate OCI plugin configuration/);
  });

  it('keeps a third same-image OCI entry as a duplicate', async () => {
    await expect(
      load(
        [{ package: basePackage }],
        [{ package: ref }, { package: inherit }, { package: `${image}:2!foo` }],
      ),
    ).rejects.toThrow(/Duplicate plugin configuration/);
  });

  it('does not combine refs and inherit entries for different images with the same name', async () => {
    const other = 'oci://other.example.com/foo';
    const plugins = await load(
      [{ package: basePackage }, { package: `${other}:1!foo` }],
      [
        { package: ref, pluginConfig: { source: 'first' } },
        { package: `${other}:{{inherit}}`, pluginConfig: { source: 'second' } },
      ],
    );
    expect(Object.keys(plugins)).toHaveLength(2);
    expect(plugins[key]?.pluginConfig).toEqual({ source: 'first' });
    expect(plugins[`${other}:!foo`]?.pluginConfig).toEqual({
      source: 'second',
    });
  });

  it('keeps an unresolved ref as an error', async () => {
    await expect(
      load(
        [{ package: basePackage }],
        [{ package: 'ref://missing' }, { package: inherit }],
      ),
    ).rejects.toThrow(/no plugin named 'missing'/);
  });

  it('keeps a pathless reference to a multi-plugin image ambiguous', async () => {
    await expect(
      load(
        [{ package: `${image}:1!a` }, { package: `${image}:1!b` }],
        [{ package: ref }, { package: inherit }],
      ),
    ).rejects.toThrow(/Ambiguous path-less OCI reference/);
  });
});
