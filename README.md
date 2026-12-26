# dsh-swarm

给 DeepSeek Harness 桌面版用的实验性插件。你说一遍要做什么，就能让几个 AI 分头干活。

比如修一个小 bug，可以让一个 AI 改代码，另一个补测试，第三个独立跑一遍。没通过，就把问题退回给原来的人去改。你在同一个看板上就能看到谁在忙、哪里卡住了、最后到底测过没有。

**[下载安装包](https://github.com/snake-aabb-wtf/dsh-swarm/releases)** · [怎么安装](#怎么安装) · [试一试](#试一试) · [反馈问题](https://github.com/snake-aabb-wtf/dsh-swarm/issues)

已在 Windows 的 DeepSeek Harness Desktop **0.3.0-rc.5** 上试过。其他版本还没验证。

## 怎么安装

1. 打开上面的下载页，展开最新版本下面的 **Assets（资源）**，下载名字以 `.tgz` 结尾的文件。**不用解压**，标着 `Source code` 的两个文件是源码。
2. 把安装包放在打算长期保留的文件夹里。在 Windows 上，右键点文件，选「复制文件地址」。
3. 打开 DeepSeek Harness，进入「插件 → 添加插件」，粘贴文件的完整路径。如果两边带有双引号，去掉引号。点「安装」，然后启用插件。
4. 打开一个**标准模式**的对话，输入 `/swarm`，看到命令提示后按 Tab，接着写任务。

安装后先把文件留着，DeepSeek Harness 以后可能还会从这个位置读取它。

## 试一试

第一次可以先让大家算道题，不用动项目文件。下面是一条完整指令。

```text
/swarm 请让两名成员分别心算 17×19 和 23×11，再让第三名成员独立验算两项和总和。只用 Swarm 工具，不读写文件，不执行命令，不联网。
```

点输入框上方的 **Swarm** 状态条，打开右侧看板。两人应该分别交出 323 和 253，第三人复算后，主对话给出总和 **576**。点「Members」还能进去看每个人的对话。

![两人分别算出结果，第三人复算，主对话汇总为 576](https://raw.githubusercontent.com/snake-aabb-wtf/dsh-swarm/main/docs/desktop/board.png)

<details>
<summary>想看看任务是怎么传下去的？</summary>

在「Graph」里点播放，就能按发帖顺序回看谁把结果交给了谁。点「Live」回到最新进度。

![协作图展示两位成员把结果交给核验者，再由核验者回报](https://raw.githubusercontent.com/snake-aabb-wtf/dsh-swarm/main/docs/desktop/graph.png)

</details>

## 用它改代码

假设项目里有个[合并区间的函数](examples/p0a)，遇到首尾相接的区间就出错。可以这样分工，把文件名换成自己项目里的。

```text
/swarm 修复区间合并。比如 [1,3] 和 [3,5] 应该合成 [1,5]。
一人只改 merge.mjs，另一人只改 merge.test.mjs，补上首尾相接和中间有空隙的测试。
第三人只负责读代码和跑测试。没通过就交回原作者修，重新跑过再汇报。
最后告诉我改了哪些文件、跑了哪些测试，还有什么没确认。
```

**先保存手头的修改。** 所有人用同一份项目文件，尽量让每个人负责不同的文件。停止任务不会撤销已经写进去的内容。

| 想做什么 | 在主对话里输入 |
| --- | --- |
| 查看进度 | `/swarm board` |
| 中途补一句要求 | `/swarm post @coordinator 也请检查空数组，别改现有接口。` |
| 让原来的成员接着做 | `/swarm post @tests 请再补一个空数组的测试。`（把 `tests` 换成看板里的名字） |
| 停掉整组任务 | `/swarm stop` |

普通的停止按钮只管当前对话。重启应用后，可以先看一下文件和看板，再点名让成员继续。看板上的消息对这组成员可见，请别贴密钥。

## 会多花额度吗？

会。每位成员都使用你当前选择的模型，分别消耗额度。插件本身不用另外填密钥。简单问题直接问就好，能拆开做、又值得专门检查的任务更适合用 Swarm。

如果没有成功分工，先检查是否在标准模式、模型能否使用工具，以及还有多少可用的子智能体名额。最少需要两个名额，上面的例子需要三个。看板里的 `@monitor` 只负责计时提醒，不调用模型。

<details>
<summary>给想自己改插件或发布新版的人</summary>

使用 Node.js `^24.22.3 || >=26.13.1`。在项目目录里运行以下命令就能检查代码、跑测试，再打出本地安装包。

```sh
npm ci --ignore-scripts
npm run check
npm test
npm pack
```

发布下一个实验版时，在 `main` 上运行下面几行。GitHub 会在版本号改变后自动测试，全部通过才会发布并附上安装包。

```sh
npm version prerelease --preid=experimental --no-git-tag-version
git add package.json package-lock.json
git commit -m "发布下一个实验版"
git push origin main
```

也可以推送与 `package.json` 版本号一致的 `v` 开头的标签。相同版本只发布一次。普通的代码或文档更新不会发版。

</details>

## 许可证

[MIT](LICENSE)
