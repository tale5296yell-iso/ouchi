# 天気のアイコン（段階U）

ホームの家の欄と天気の表示に使うアイコン。見本は `docs/design/assets/details.png`（天気・リュック・クリップボードの3点）の質感・光・色味。

| ファイル | 中身 |
|---|---|
| sunny.png | 晴れ |
| partly-cloudy.png | 晴れ時々くもり |
| cloudy.png | くもり |
| rain.png | 雨（しとしと） |
| snow.png | 雪 |
| thunder.png | 雷雨 |
| night-clear.png | 夜・晴れ（月と小さな星） |
| night-cloudy.png | 夜・くもり |

- 1つの絵に1枚、背景は透明の PNG、640×640px 程度、文字なし。
- 画面では R2 の `art/` に入れ、ログインの後だけ `/api/assets/art/:name.png` で返す（静的なファイルには置かない）。
