/* Public configuration, one source for both builds. tools/build.mjs rewrites the ENV
   line (and nothing else) for dist/prod; the source tree runs as the test copy.

   The anon key is public by design: what a signed-in user may read or write is decided
   by row level security in the database, not by keeping this string secret. It is the
   same legacy JWT anon key the live app uses (see pwa/config.js for why not the newer
   sb_publishable_ format). Never put a service key or any password in this file. */

export const ENV = 'test';

const ENVS = {
  /* The private test copy. Its own session key, so signing out here never signs the
     live app out; the device key is shared on purpose (one phone is one device). */
  test: {
    NS: 'pptest-',
    SESSION_KEY: 'pptest-session',
    SHELL_CACHE_PREFIX: 'pptest-shell-',
    AUDIO_CACHE: 'pptest-audio-v1',
    WIPE_LEGACY: false,          // never touches the live app's storage
    TEST_COPY: true,
    ALLOW_SIGNUP: false,         // sign-in only
  },
  /* What goes to the live address at the switch. The new courses keep their own keys
     (pp2-), but the sign-in session is the live app's, so nobody is signed out, and a
     sign-out or a revocation here also clears the archive side's copy of that account. */
  prod: {
    NS: 'pp2-',
    SESSION_KEY: 'policy-prep-session',
    SHELL_CACHE_PREFIX: 'policy-prep-b',
    AUDIO_CACHE: 'pp2-audio-v1',
    WIPE_LEGACY: true,
    TEST_COPY: false,
    ALLOW_SIGNUP: true,          // still subject to app_settings.allow_self_signup
  },
};

const E = ENVS[ENV];
export const {
  NS, SESSION_KEY, SHELL_CACHE_PREFIX, AUDIO_CACHE, WIPE_LEGACY, TEST_COPY, ALLOW_SIGNUP,
} = E;

/** Build number. The update push compares it with app_release.min_build. */
export const BUILD = 100;
export const APP_VERSION = `build ${BUILD}${TEST_COPY ? ' (test)' : ''}`;

/** One phone is one device for every build and the live app: the lock is per phone. */
export const DEVICE_KEY = 'policy-prep-device';

/** What the archive side (archive/, the live app as it is today) keeps on the phone.
    Only cleared when WIPE_LEGACY is on. */
export const LEGACY = {
  localStorage: ['policy-prep-v1', 'policy-prep-read', 'policy-prep-audio-lru'],
  indexedDB: 'policy-prep',
  audioCache: 'policy-prep-audio-v2',
};

export const SUPABASE_URL = 'https://xmbiqxdozrysvoqxdbns.supabase.co';
export const SUPABASE_ANON_KEY =
  'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJpc3MiOiJzdXBhYmFzZSIsInJlZiI6InhtYmlxeGRvenJ5c3ZvcXhkYm5zIiwicm9sZSI6ImFub24iLCJpYXQiOjE3ODcyNTc1NTQsImV4cCI6MjEwMjgzMzU1NH0.OrJBNy0LZ1AOqJYiAKDgFUA-uEJuELdaVZX_QvqwKVI';
