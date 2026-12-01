import 'dotenv/config'; 

export function assertNotProduction(scriptName: string): void {
  const env = (process.env.NODE_ENV ?? '').trim().toLowerCase();
  if (env === 'production') {
    console.error(
      `\n✖ ${scriptName} refused to run: NODE_ENV is "production".\n` +
        '  This script deletes data and is for local/dev/test databases only.\n',
    );
    process.exit(1);
  }
}