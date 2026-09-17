import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { scanInventory } from '../scripts/inventory.mjs';

test('source scanner records source-grounded declarations, tokens, icons, assets and uncertainty', t => {
  const root = mkdtempSync(join(tmpdir(), 'inventory-')); t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, 'App.swift'), `import SwiftUI
struct ExampleApp: App {
  var body: some Scene { WindowGroup { CardView() } }
}
struct CardView: View {
  @State private var editing = false
  private let cornerRadius: CGFloat = 12
  var body: some View {
    Button("Edit") { editing = true }
      .padding(12)
      .sheet(isPresented: $editing) { Text("Editor") }
    Image(systemName: "pencil")
    // Text("Not real")
  }
}
`);
  mkdirSync(join(root, 'Assets.xcassets/Accent.colorset'), { recursive: true });
  writeFileSync(join(root, 'Assets.xcassets/Accent.colorset/Contents.json'), JSON.stringify({ colors: [{ idiom: 'universal', color: { components: { red: '0.2', green: '0.3', blue: '0.4', alpha: '1' } } }] }));
  writeFileSync(join(root, 'picture.svg'), '<svg></svg>'); writeFileSync(join(root, 'Font.otf'), 'font bytes');
  const inventory = scanInventory({ sourceRoot: root, projectRoot: root, platform: 'macos' });
  assert.equal(inventory.exhaustive, false); assert.equal(inventory.sources.length, 1); assert.ok(inventory.unknowns.length);
  assert.ok(inventory.nodes.some(node => node.type === 'surface' && node.kind === 'sheet'));
  assert.ok(inventory.nodes.some(node => node.type === 'state' && node.name === 'editing' && node.declarationOnly));
  assert.ok(inventory.tokens.some(token => token.name === 'cornerRadius')); assert.ok(inventory.tokens.some(token => token.kind === 'color-catalog'));
  assert.ok(inventory.icons.some(icon => icon.name === 'pencil')); assert.ok(inventory.assets.some(asset => asset.kind === 'font'));
  assert.ok(inventory.nodes.every(node => node.status === 'inferred')); assert.ok(!inventory.nodes.some(node => node.label === 'Not real'));
  const fingerprint = inventory.sourceFingerprint; writeFileSync(join(root, 'App.swift'), 'struct Other: View { var body: some View { Text("Other") } }');
  assert.notEqual(scanInventory({ sourceRoot: root }).sourceFingerprint, fingerprint);
});
test('file budgets fail clearly rather than silently claim complete discovery', t => {
  const root = mkdtempSync(join(tmpdir(), 'inventory-')); t.after(() => rmSync(root, { recursive: true, force: true }));
  writeFileSync(join(root, 'A.swift'), ''); writeFileSync(join(root, 'B.swift'), '');
  assert.throws(() => scanInventory({ sourceRoot: root, maxFiles: 1 }), /File limit/);
});
