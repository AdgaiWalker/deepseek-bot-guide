# 首课案例

## 决定

已有一批本地 Markdown 笔记，先试 Joplin 还是 Obsidian 来继续编辑？

## 硬条件

直接使用已有文件夹，保留子目录，编辑后写回原路径。无需安装额外插件，也无需逐条关联文件。

## 案例出处

根据一位 Joplin 用户遇到的本地文件编辑问题改编。示范结论由教程整理。
[论坛原帖](https://discourse.joplinapp.org/t/question-how-do-i-work-on-local-files-load-save/39547)

## 资料 A

[Joplin 官方导入说明](https://joplinapp.org/help/apps/import_export/#importing-from-markdown-files)
对应段落为 Importing from Markdown files。核对日期为 2026-12-02。
摘记。桌面应用可以导入 Markdown 目录，目录层级在应用内成为笔记本、子笔记本和笔记。这段说明的是导入后的结构。

## 资料 B

[External File Sync 插件作者说明](https://joplinapp.org/plugins/plugin/cx.mccormick.syncnotes/)
对应段落为 Features 和 Usage。核对日期为 2026-12-02。插件页面版本为 0.1.5。
摘记。插件把单条 Joplin 笔记和磁盘文件关联起来，修改已关联的笔记可以写回外部文件。用法是先选笔记，再选要关联的文件。

## 资料 C

[Obsidian 官方存储说明](https://obsidian.md/help/data-storage)
对应段落为正文开头两段与 Vault settings。核对日期为 2026-12-02。
摘记。笔记本体是本地文件夹及其子目录里的 Markdown 文件，也能用普通文本编辑器打开。Obsidian 可将文件夹作为笔记库，并可在库的根目录创建配置目录。
待验证。实际打开副本后，确认保存确实写回指定路径，以及子目录中的文件仍能原位打开。
