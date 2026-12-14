# 首課案例

## 決定

已有一批本地 Markdown 筆記，先試 Joplin 還是 Obsidian 來繼續編輯？

## 硬條件

直接使用已有資料夾，保留子目錄，編輯後寫回原路徑。無需安裝額外外掛，也無需逐條關聯檔案。

## 案例出處

根據一位 Joplin 使用者遇到的本地檔案編輯問題改編。示範結論由教程整理。
[論壇原帖](https://discourse.joplinapp.org/t/question-how-do-i-work-on-local-files-load-save/39547)

## 資料 A

[Joplin 官方匯入說明](https://joplinapp.org/help/apps/import_export/#importing-from-markdown-files)
對應段落為 Importing from Markdown files。核對日期為 2026-12-02。
摘記。桌面應用可以匯入 Markdown 目錄，目錄層級在應用內成為筆記本、子筆記本和筆記。這段說明的是匯入後的結構。

## 資料 B

[External File Sync 外掛作者說明](https://joplinapp.org/plugins/plugin/cx.mccormick.syncnotes/)
對應段落為 Features 和 Usage。核對日期為 2026-12-02。外掛頁面版本為 0.1.5。
摘記。外掛把單條 Joplin 筆記和磁碟檔案關聯起來，修改已關聯的筆記可以寫回外部檔案。用法是先選筆記，再選要關聯的檔案。

## 資料 C

[Obsidian 官方儲存說明](https://obsidian.md/help/data-storage)
對應段落為正文開頭兩段與 Vault settings。核對日期為 2026-12-02。
摘記。筆記本體是本地資料夾及其子目錄裡的 Markdown 檔案，也能用普通文字編輯器開啟。Obsidian 可將資料夾作為筆記庫，並可在庫的根目錄建立配置目錄。
待驗證。實際開啟副本後，確認儲存確實寫回指定路徑，以及子目錄中的檔案仍能原位開啟。
