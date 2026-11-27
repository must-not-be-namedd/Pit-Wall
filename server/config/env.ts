import dotenv from 'dotenv';
import path from 'node:path';

// Load local gitignored secrets first, then fallback to .env
dotenv.config({ path: path.resolve(process.cwd(), '.env.local') });
dotenv.config();
