// O tsc só leva o TypeScript; as migrações e a lista de senhas vão à mão.
import { cpSync } from 'node:fs';

cpSync('src/db/migrations', 'dist/db/migrations', { recursive: true });
cpSync('src/auth/common-passwords.txt', 'dist/auth/common-passwords.txt');
