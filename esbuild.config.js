const path = require('path');
const fs = require('fs/promises');
const esbuild = require('esbuild');
const { promisify } = require('util');
const { execFile } = require('child_process');
const { version } = require('./manifest.json');

const outDir = path.resolve(__dirname, 'dist');
const deploymentDir = path.resolve(__dirname, 'deployment');
const zipName = `gpt-session-exporter-${version}.zip`;
const isProd = process.env.NODE_ENV === 'production';
const execFileAsync = promisify(execFile);

async function buildAll() {
	// Clean build output before recreating it.
	await fs.rm(outDir, { recursive: true, force: true });
	await fs.mkdir(outDir, { recursive: true });
	// Clean deployment package directory so stale zips do not linger.
	await fs.rm(deploymentDir, { recursive: true, force: true });

	await esbuild.build({
		entryPoints: ['src/background.ts'],
		outfile: path.join(outDir, 'background.js'),
		bundle: true,
		format: 'esm',
		sourcemap: !isProd,
		minify: isProd
	});

	await esbuild.build({
		entryPoints: ['src/contentScript.ts'],
		outfile: path.join(outDir, 'contentScript.js'),
		bundle: true,
		format: 'iife',
		sourcemap: !isProd,
		minify: isProd
	});

	// Ensure the extension manifest ships alongside the compiled scripts.
	await fs.copyFile(
		path.resolve(__dirname, 'manifest.json'),
		path.join(outDir, 'manifest.json')
	);

	// Package build artifacts into a zip under deployment/.
	await fs.mkdir(deploymentDir, { recursive: true });
	await fs.rm(path.join(deploymentDir, zipName), { force: true });
	await execFileAsync('zip', ['-r', zipName, '.'], { cwd: outDir });
	await fs.rename(
		path.join(outDir, zipName),
		path.join(deploymentDir, zipName)
	);
}

buildAll().catch(error => {
	console.error(error);
	process.exitCode = 1;
});
