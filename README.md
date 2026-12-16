# 推荐论文雷达 · RecSys Daily

一个面向推荐系统研究者的每日 arXiv 论文浏览站。界面参考“每日论文笔记”的高密度浏览方式，加入可视月历、推荐分、研究方向筛选、机构信息、全文检索、个性化关注和本地收藏。
`conferences.html` 提供独立的会议推荐论文库：按年份、CCF 等级、会议和推荐主题浏览 2024 年及以后 SIGIR、KDD、WWW、CIKM、WSDM、ICDM 与 RecSys 的正式出版论文。CCF A/B 标注依据 CCF 官方目录；RecSys 单独标记为“领域旗舰”。
从 2026 年 9 月 10 日开始，GitHub Actions 会在北京时间工作日上午 10:17 自动从 arXiv 检索最新论文；若 GitHub 未触发，会在 10:47 和 11:17 备用重试，当天已经更新时自动跳过重复抓取、模型调用和部署。（tips：有些论文不挂 arXiv，所以针对特定会议，例如 SIGIR/RecSys 等，后续可以继续补充会议官网见刊的论文。）
https://wei0413.github.io/recommendation-daily/
觉得项目有用欢迎点个star，有问题/改进意见可以在issue上提。

## LLM 与 Agent

[进入新频道](https://wei0413.github.io/recommendation-daily/?channel=llm#latest)。自 2026-09-01 起按 arXiv 首次提交日（UTC）归档。标题关键词检索涵盖 LLM、语言模型、Agent、Agentic、检索增强生成等，再按标题、摘要和学科过滤，归入一个主方向。关键词规则可能漏收或误分。日历按天加载，支持跨月、摘要检索、独立收藏、关注及只看全文笔记。

工作流 `LLM and Agent daily` 每天北京时间 10:17 计划执行，11:47 备用。先抓取并发布元数据，再独立发布中文笔记。每次重查上次成功抓取日前 7 天到当前日期，按 arXiv ID 合并，保留已有笔记。手动运行会重新检查元数据。可用 `python scripts/update_llm.py --from-date 2026-09-01` 重查历史。

新频道复用同 ID 的推荐频道全文笔记。另用仓库 Secret `ANTHROPIC_AUTH_TOKEN`（兼容 `ANTHROPIC_API_KEY`）访问智谱，模型由变量 `LLM_NOTE_MODEL` 指定，默认 `glm-5.1`。每天按北京时间最多选 50 篇未解读论文，按提交日从新到旧补齐。按论文计数，长文分段及格式重试可能产生多次请求。已记录的当日尝试不会在备用任务重复计费。失败时保留原始摘要和 PDF 入口。使用 `python scripts/enrich_llm.py` 可在配置同一模型环境后本地运行。

## 本地预览

```bash
python -m http.server 8000 -d dist
```

然后打开 `http://localhost:8000`。直接双击 HTML 时，浏览器会阻止读取 JSON 数据，因此需要一个本地 HTTP 服务。

## 自动更新

`scripts/update_papers.py` 使用 arXiv 公共 API，从 `cs.IR`、`cs.LG`、`cs.AI`、`cs.CL`、`cs.CV` 和 `stat.ML` 中拉取近期推荐系统论文；宽泛 API 查询不可用时，会通过 arXiv 官方 RSS 发现当天候选论文，再从单篇摘要页的 citation 元数据补齐准确提交日期。脚本根据标题、摘要、时效和论文类型计算阅读排序分，并自动标注研究方向。`scripts/enrich_affiliations.py` 从公开论文页补充机构信息；`scripts/enrich_papers.py` 下载并解析 arXiv PDF 全文，再使用 Anthropic 兼容接口，为 2026-09-10 及之后的论文生成文章简介、重点思路、分析总结和个人观点。长论文会先逐段通读并提取证据，再汇总成最终笔记；PDF 无法读取时不会退回为摘要推断。分类覆盖生成式推荐、LLM 与 Agent、序列与会话、多模态、联邦与隐私、图与知识增强、跨域与冷启动、对话交互、公平可信、强化学习、评测复现和工业系统等方向。

GitHub Actions 会在北京时间工作日上午 10:17 运行，并在 10:47、11:17 提供两次备用调度；备用任务会先检查北京时间当天是否已成功更新，已更新则直接跳过。更新数据后会部署到 GitHub Pages；也可以在 Actions 页面手动触发，手动触发始终执行。没有配置大模型密钥时，论文抓取、分类和发布仍会运行，只跳过中文笔记生成。

`scripts/update_conference_papers.py` 从 Crossref 的 DOI/会议论文集记录中读取正式出版论文，再用高精度标题规则筛选推荐系统研究，生成轻量索引 `dist/data/conference-index.json` 和按年份拆分的数据文件。页面默认只读取最新年份，切换年份时再按需加载，避免一次下载全部历史论文。合并本分支后，`Update conference papers` 工作流每周一北京时间 11:37 更新一次；也可手动指定起止年份和单次全文笔记处理上限。

会议论文的机构信息优先来自 Crossref 作者 affiliation。`scripts/discover_conference_pdfs.py` 会为全部论文通过 Unpaywall 发现合法开放 PDF；`scripts/sync_conference_notes.py` 会先复用标题完全匹配的 arXiv PDF 全文笔记；`scripts/enrich_conference_papers.py` 再读取其余开放全文，使用与每日论文相同的 Anthropic 兼容接口生成文章主题、研究问题、主要贡献、重点思路、分析总结和个人观点。没有开放 PDF 的论文不会退回为仅凭标题或摘要生成笔记。全文笔记按论文拆分保存在 `dist/data/conference-notes/`，仅在读者点击“展开笔记”时加载。

每日页和会议页共用公开浏览量与点赞计数；计数服务自 2026-11-18 起重新累计。第三方计数暂时不可用时显示最近一次本机缓存，点赞会先保存在浏览器并在后续访问时自动重试同步。每日论文收藏与会议论文收藏分别保存在当前浏览器中。

## 发布到 GitHub

不需要购买服务器。进入仓库 **Settings → Pages**，将 **Build and deployment / Source** 设置为 **GitHub Actions**。首次运行 `Update papers and deploy` 工作流后，站点会公开发布到：

`https://wei0413.github.io/recommendation-daily/`

如需自动生成中文笔记，在仓库 **Settings → Secrets and variables → Actions** 中配置：

- Secret：`ANTHROPIC_AUTH_TOKEN`（只保存新生成的密钥，不要写进仓库）
- Variable：`ANTHROPIC_BASE_URL`，值为 `https://open.bigmodel.cn/api/anthropic`
- 可选 Variable：`ANTHROPIC_MODEL`，未配置时使用 `glm-4.5-air`

之后在 **Actions** 页面手动运行一次 `Update papers and deploy`。如需自己的域名，可在 Pages 设置中继续绑定域名和 HTTPS。

## 数据说明

论文元数据与公开 affiliation 来自 [arXiv](https://arxiv.org/)。“推荐分”综合标题和摘要中的推荐系统相关性、综述/基准/工业实践等内容信号及论文新近程度，仅用于安排阅读顺序，不是引用量，也不代表论文质量或最终学术判断。研究方向旁的数字会随当前日期、搜索和关注条件实时变化。关注方向、关键词和收藏只保存在当前浏览器中。页面右上角显示两个公开站点共享的累计浏览量，并支持同一浏览器按北京时间每天点赞一次；计数使用无需在前端暴露密钥的公开 Counter API。

## 设计及来源参考

https://arxiv-daily.com/#dates=2026-09-09%7E2026-09-10

## 实现支持

Codex、github-action[bot]
