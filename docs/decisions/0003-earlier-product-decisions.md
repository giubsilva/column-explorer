# 0003. Earlier product decisions (before 2026-12-16)

Status: accepted
Date: 2026-12-16 (recorded from the changelog; the decisions are older)

These decisions were made before decision records existed. The full options were not written down.
The known limits that follow from them are listed for users in the README ("Known limits").

| Decision | Reason |
|---|---|
| No automatic sync between a terminal and the folder pane | Moving in one must never change the other by accident. **Show folder** and **cd here** do it on request. |
| **cd here** works only while the shell waits at its prompt | It must never type into a running program. In WSL terminals the app cannot tell when a command runs, so **cd here** is not available there yet. |
| Ctrl+C does not stop some dev servers; a **Stop** button force-stops them | A known Windows problem with how those programs handle Ctrl+C. |
| No web browser tab | Only WebView2 could be embedded: about 100 MB for each tab, and menus cannot draw over it. |
| Restored terminals do not restart their programs | Not recorded. |
| "Keep ready in the background" is off by default | Not recorded. |
| Only one copy of the app runs | Not recorded. Effect: a second start shows the running window, and a folder passed in opens as a new tab. |
| Content search uses Windows Search where it indexes the folder, and reads files itself elsewhere | Windows Search is instant and covers old Office files. The app's own reader covers folders outside the index. |
