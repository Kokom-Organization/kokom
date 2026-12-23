import { existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const packageRoot = resolve(fileURLToPath(new URL('..', import.meta.url)));
const repoRoot = resolve(packageRoot, '..', '..');
const protoRoot = resolve(repoRoot, 'proto');
const outputDir = resolve(packageRoot, 'src', 'generated');

function findProtoFiles(dir) {
  if (!existsSync(dir)) return [];
  const files = [];
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...findProtoFiles(full));
    } else if (entry.name.endsWith('.proto')) {
      files.push(full);
    }
  }
  return files.sort();
}

function findTsProtoPlugin() {
  const binaryName =
    process.platform === 'win32' ? 'protoc-gen-ts_proto.cmd' : 'protoc-gen-ts_proto';
  const localCandidates = [
    resolve(packageRoot, 'node_modules', '.bin', binaryName),
    resolve(repoRoot, 'node_modules', '.bin', binaryName),
  ];
  for (const candidate of localCandidates) {
    if (existsSync(candidate)) {
      return candidate;
    }
  }
  return null;
}

const protoFiles = findProtoFiles(protoRoot);

if (protoFiles.length === 0) {
  console.log('No .proto files found in proto/ yet.');
  console.log('Expected contract locations (Kokom spec section 7):');
  console.log('  - proto/identity/v1/identity.proto (owner: M1)');
  console.log('  - proto/group/v1/group.proto       (owner: M2)');
  console.log('  - proto/call/v1/call.proto         (owner: M3)');
  console.log('Once merged into proto/, re-run: pnpm --filter @kokom/grpc proto:gen');
  process.exit(0);
}

const protocCheck = spawnSync('protoc', ['--version'], { encoding: 'utf8' });
if (protocCheck.status !== 0) {
  console.error('Found .proto files, but `protoc` is not installed on PATH.');
  console.error('Install Protocol Buffers compiler (protoc), then re-run proto:gen.');
  process.exit(1);
}

mkdirSync(outputDir, { recursive: true });
const tsProtoPlugin = findTsProtoPlugin();
const args = [
  `--proto_path=${protoRoot}`,
  ...(tsProtoPlugin ? [`--plugin=protoc-gen-ts_proto=${tsProtoPlugin}`] : []),
  `--ts_proto_out=${outputDir}`,
  '--ts_proto_opt=outputServices=grpc-js',
  '--ts_proto_opt=esModuleInterop=true',
  '--ts_proto_opt=env=node',
  ...protoFiles,
];

const result = spawnSync('protoc', args, { stdio: 'inherit' });
if (result.status !== 0) {
  process.exit(result.status ?? 1);
}

console.log(
  `Generated TypeScript definitions for ${protoFiles.length} proto file(s) in ${outputDir}`,
);
