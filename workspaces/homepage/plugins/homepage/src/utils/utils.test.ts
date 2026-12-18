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
import {
  getDismissedEntityIllustrationUsers,
  addDismissedEntityIllustrationUsers,
  hasEntityIllustrationUserDismissed,
} from './utils';

describe('Entity Illustration Dismissal Utils', () => {
  const key = 'homepage/dismissedEntityIllustrationUsers';

  beforeEach(() => {
    localStorage.clear();
  });

  describe('getDismissedEntityIllustrationUsers', () => {
    it('should return an empty array if localStorage is empty', () => {
      expect(getDismissedEntityIllustrationUsers()).toEqual([]);
    });

    it('should return parsed array if data is present in localStorage', () => {
      localStorage.setItem(key, JSON.stringify(['user1']));
      expect(getDismissedEntityIllustrationUsers()).toEqual(['user1']);
    });

    it.each([
      ['invalid JSON', '{not valid json'],
      ['null', 'null'],
      ['an object', '{}'],
      ['a string', '"user1"'],
      ['a number', '42'],
    ])(
      'should return an empty array if stored value is %s',
      (_label, value) => {
        localStorage.setItem(key, value);
        expect(getDismissedEntityIllustrationUsers()).toEqual([]);
      },
    );

    it('should not write to localStorage when stored value is malformed', () => {
      localStorage.setItem(key, '{not valid json');
      const setItemSpy = jest.spyOn(Storage.prototype, 'setItem');
      try {
        getDismissedEntityIllustrationUsers();
        expect(setItemSpy).not.toHaveBeenCalled();
        expect(localStorage.getItem(key)).toBe('{not valid json');
      } finally {
        setItemSpy.mockRestore();
      }
    });
  });

  describe('addDismissedEntityIllustrationUsers', () => {
    it('should add a new username to localStorage', () => {
      addDismissedEntityIllustrationUsers('user1');
      const stored = JSON.parse(localStorage.getItem(key) || '[]');
      expect(stored).toContain('user1');
    });

    it('should not add duplicate usernames', () => {
      localStorage.setItem(key, JSON.stringify(['user1']));
      addDismissedEntityIllustrationUsers('user1');
      const stored = JSON.parse(localStorage.getItem(key) || '[]');
      expect(stored).toEqual(['user1']);
    });

    it.each([
      ['invalid JSON', '{not valid json'],
      ['null', 'null'],
      ['an object', '{}'],
    ])('should store a valid list if stored value is %s', (_label, value) => {
      localStorage.setItem(key, value);
      addDismissedEntityIllustrationUsers('user1');
      expect(JSON.parse(localStorage.getItem(key) || '')).toEqual(['user1']);
    });
  });

  describe('hasEntityIllustrationUserDismissed', () => {
    it('should return true if username is in localStorage', () => {
      localStorage.setItem(key, JSON.stringify(['user1']));
      expect(hasEntityIllustrationUserDismissed('user1')).toBe(true);
    });

    it('should return false if username is not in localStorage', () => {
      localStorage.setItem(key, JSON.stringify(['user2']));
      expect(hasEntityIllustrationUserDismissed('user1')).toBe(false);
    });

    it.each([
      ['invalid JSON', '{not valid json'],
      ['null', 'null'],
      ['an object', '{}'],
      ['a string containing the username', '"user1"'],
    ])('should return false if stored value is %s', (_label, value) => {
      localStorage.setItem(key, value);
      expect(hasEntityIllustrationUserDismissed('user1')).toBe(false);
    });
  });
});
