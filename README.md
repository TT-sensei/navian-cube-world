# ナビアン・キューブワールド

6つの島（火・水・草・光・闇・風）をめぐり、3Dキューブの数・高さ・見え方・組み立てを学ぶミッションと、自由建築を楽しむ学習アプリ。

- キャラのボクセルは、こちらで制作した6体のナビアン（目が面一の修正版）に置き換え済み。
  データは `src/navian-voxel-data.ts`（元データは `~/workspace/voxel-navian/navian-*.json`）。
  対応：風=風の雲／草=キノコ／光=電気キツネ／水=水スライム／火=溶岩岩／闇=闇スライム。
- 外部CDN・外部APIなし。three.js 0.186.1 は `vendor/` に同梱。記録はlocalStorageのみ。
- ビルド：`esbuild src/main.ts --bundle --format=esm --external:three --external:three/addons/* --outfile=dist/bundle.js`
- ローカル確認：このフォルダで `python3 -m http.server` を起動して index.html を開く。
