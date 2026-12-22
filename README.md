# <img src="icon.svg" width="36" height="36" alt=""> opencode go 订阅用量消耗统计

在 **更多 → 设置 → 用量消耗** 中查看 OpenCode Go 订阅额度，以及通过第三方模型供应商 `opencode-go` 消耗的 token 和按模型价格表折算的美元费用。

GitHub：<https://github.com/dongx114/opencode-go-usage>

> GitHub 仓库地址使用 ASCII slug `opencode-go-usage`（平台限制）；项目名、插件标题和页面标题是 **opencode go 订阅用量消耗统计**。

页面包含三个模块：

- **订阅额度**：填入 OpenCode Go API key，显示 5 小时、周、月三个横向额度条；每条显示已用百分比与重置时间。
- **总消耗额度**：本机 DSH 对话中，各模型消费金额除以各自套餐月额度池后的合计，显示为两位小数的百分比。模型明细默认收起，点击「展开」后先显示原来的美元「总消耗（估算）」，再显示各模型金额；点击「收起」折叠。
- **每日消耗**：固定 7 天的堆叠柱状图，只需选择「显示终止日期」；柱子按模型分色，悬停显示该日各模型金额与当日合计。

默认收起模型明细时，采用紧凑的总消耗和每日消耗布局，方便在同一屏查看三项订阅额度。

## 侧栏剩余额度圆环（0.2.12 起）

左下角「更多」按钮右侧显示 OpenCode Go 的**月剩余额度**圆环：例如官方已用 70%，圆环填充及中间数字显示剩余 30%。原按钮横向缩短，仍保留原菜单。侧栏折叠时圆环独立显示，不挤占原按钮。

点击圆环出现小型只读浮层，只列出「5 小时／周额度／月额度」三项剩余百分比。点击外部或按 Escape 关闭；没有输入框、编辑项或额外操作按钮，浮层会随窗口和侧栏尺寸调整位置。

- 数据来自官方订阅用量接口，使用此前在「设置 → 用量消耗」保存的 key。不会把本机累计估算当作订阅当前月额度，也不会把 key 返回侧栏。
- 启动时读取，此后每分钟自动检查；页面隐藏时暂停，重新可见、窗口获得焦点及打开浮层时再次检查。宿主缓存一分钟并合并并发请求；设置页的手动查询也会更新此缓存，避免重复请求。
- 未保存 key、缺少某项数据或该窗口已到重置时间时显示 `--`。临时断网可保留尚未过期的上次结果，圆环变淡，悬停提示无法更新；身份验证失败不显示旧账户数据为当前结果。
- 只读查询不写入消费账本，不产生模型调用。账号百分比缓存只在宿主内存中保存，重启后重新读取。key 的新增、替换、清除仍在原设置页完成。
- 使用 DSH 官方 `sidebar.footer.action` 插槽及浏览器原生 popover；仅在本插件存在时对底部区域做定向布局。停用插件后原布局恢复。已验证 DSH 0.3.0-rc.3，需使用提供该插槽的版本。

## 安装

### 在 DSH 里直接安装（推荐）

DSH 的插件安装器支持 GitHub 仓库地址，不需要先 clone、构建或手动修改 profile：

1. 打开 **插件 → 添加插件**。
2. 在「包名或地址」中填入：

   ```text
   https://github.com/dongx114/opencode-go-usage
   ```

   或：

   ```text
   github:dongx114/opencode-go-usage
   ```

3. 点「安装」，完成后启用 **opencode go 订阅用量消耗统计**。
4. 刷新页面，从 **更多 → 设置 → 用量消耗** 进入。

GitHub 地址安装需要本机有 `git`。没有 `git` 时可以下载源码 ZIP，再按下一节打成 `.tgz` 包安装。插件没有构建步骤、没有安装脚本、没有必需的 npm 运行时依赖，安装后即可使用。消耗统计会自动采集；额度需要在页面里填入 OpenCode Go API key。

直接填写**本地源码目录**可能建立目录链接，安装后仍依赖该目录。希望安装后能移走源码，请使用下面的 `.tgz` 方式。

### 独立安装（本地 .tgz 包）

插件可以打成一个包含全部运行文件的 npm 包，安装到 DSH 自己的用户目录后，不再依赖克隆或解压出来的源码目录。这里的「独立」指不依赖外部源码目录；插件仍由 DSH 加载运行。

1. 下载或克隆源码。在 PowerShell 中设置源码路径和安装包目录：

   ```powershell
   $pluginSource = 'D:\path\to\opencode-go-usage'  # 改成自己的源码目录
   $dshHome = if ($env:DSH_HOME) { $env:DSH_HOME } else { Join-Path $env:USERPROFILE '.dsh' }
   $packageDir = Join-Path $dshHome 'plugins\local-packages'
   New-Item -ItemType Directory -Path $packageDir -Force | Out-Null
   ```

2. 打包，不运行生命周期脚本：

   ```powershell
   Push-Location $pluginSource
   try {
     npm pack --ignore-scripts --pack-destination $packageDir
     if ($LASTEXITCODE -ne 0) { throw '插件打包失败，请先解决错误。' }
   } finally {
     Pop-Location
   }
   ```

   当前版本输出 `dsh-opencode-go-usage-0.2.12.tgz`。打包只需要 Node.js/npm，无需先执行 `npm install` 或构建。

3. **首次安装**：打开 DSH 的 **插件 → 添加插件**，填入刚生成的 `.tgz` 文件的绝对路径，安装并启用该插件。不要填写源码目录。例如：

   ```text
   C:\Users\你的用户名\.dsh\plugins\local-packages\dsh-opencode-go-usage-0.2.12.tgz
   ```

4. 重新加载 DSH，进入 **更多 → 设置 → 用量消耗**。确认安装正常后，外部源码目录可以移动或删除。

保留 DSH 用户目录中的 `.tgz` 包：它是本地依赖的安装来源，后续重装和依赖恢复会用到。备份 DSH 用户目录时一并保留 `plugins/local-packages`。

### 从 link 安装迁移为独立安装

已经安装同名插件时，不必先卸载或删除统计数据：

1. 在 DSH 中选择 **应用 → 退出并停止任务**。
2. 按上一节打包，把 `.tgz` 放到当前 `$DSH_HOME/plugins/local-packages` 中。
3. 在同一个 PowerShell 中进入当前 profile，替换这一个依赖。下面以默认 `web` profile 为例，需要本机能运行 `pnpm`：

   ```powershell
   $profileDir = Join-Path $dshHome 'profiles\web'
   Push-Location $profileDir
   try {
     pnpm add 'file:../../plugins/local-packages/dsh-opencode-go-usage-0.2.12.tgz' --ignore-scripts
     if ($LASTEXITCODE -ne 0) { throw '插件安装失败，请先解决错误。' }
     node -p "require('node:fs').realpathSync('node_modules/dsh-opencode-go-usage')"
   } finally {
     Pop-Location
   }
   ```

   包名中的版本应与刚生成的文件一致。`pnpm add` 会重新解析依赖，安装前应检查差异，避免同时更新或删除其他插件；原有 bundle 启用项需保留。

4. 检查 profile 的 `package.json`，该依赖应变成 `file:../../plugins/local-packages/…tgz`（Windows 上也可能使用反斜杠），不再是 `link:外部目录`。上面 `realpathSync` 的结果应位于 DSH 用户目录内。pnpm 仍可能使用内部链接，但实际插件文件不能再指向外部源码目录。
5. 重新打开 DSH，检查用量消耗页面。确认正常后可以移走原源码目录；统计账本仍保存在原有 DSH 用户目录中。

如果旧源码目录已经丢失，请先恢复它，或重新下载源码打包。备份或启动时出现 `ENOENT … dsh-opencode-go-usage`，应先检查是否还残留失效的 `link:` 引用。

### 本地开发（link，需要保留源码目录）

也可以把源码放在任意目录，通过 profile 的 `link:` 依赖安装。源码不需要放进 DSH 安装目录，也不要修改 DSH 自身源码。

1. 克隆仓库（路径可自定）：

   ```powershell
   git clone https://github.com/dongx114/opencode-go-usage.git D:\deepseek\opencode-go-usage
   ```

2. 编辑当前 profile 的 `package.json`，例如 `C:\Users\<你>\.dsh\profiles\web\package.json`：

   ```json
   {
     "dependencies": {
       "dsh-opencode-go-usage": "link:D:/deepseek/opencode-go-usage"
     },
     "dsh": {
       "profile": {
         "bundles": [
           "dsh-opencode-go-usage"
         ]
       }
     }
   }
   ```

   把这两处合并进原有内容，不要覆盖已有依赖和 bundle。

3. 在 profile 目录安装链接：

   ```powershell
   cd $env:USERPROFILE\.dsh\profiles\web
   pnpm install
   ```

4. 重新加载 DSH（或在插件页停用再启用该 bundle），刷新页面后从 **更多 → 设置 → 用量消耗** 进入。

移动插件目录后，需要同步修改上面的 `link:` 路径并重新执行 `pnpm install`。删除源码目录前先移除 profile 中的依赖/bundle，否则该入口会失效。

## 文件结构

| 文件 | 作用 |
|---|---|
| `package.json` | 包入口、`dsh.bundle.patch`、client 平台声明 |
| `cordis.patch.yml` | 把 `opencode-go-usage` 插件插入 DSH 组合 |
| `index.js` | Host 侧：Session 采集、JSONL 账本、汇总/额度 HTTP 路由 |
| `prices.js` | 模型 → 三类单价表、显示名、颜色 |
| `allowance.js` | 旧版备用额度池与套餐定义 |
| `pricing.js` | 官方价格同步、规则解释、本机缓存和历史版本 |
| `client.js` | 设置页 React UI、额度卡、总消耗与 7 天图 |
| `locale/*.json` | 插件管理页的中英文元信息 |
| `icon.svg` | 插件列表和详情页的用量仪表图标 |
| `test*.mjs` | Host、client 注册、渲染 smoke 测试 |

## 订阅额度

额度来自 OpenCode Go 的官方接口 `GET https://opencode.ai/inference/go/v1/usage`（Bearer 认证）。页面把 key 发送给本机插件宿主，由宿主代请求该接口，避免浏览器的跨域限制。

- 输入 key 后点击「查询」，会保存到本机 DSH 的凭据服务（默认 `$DSH_HOME/.credentials.yaml`），刷新页面或重启 DSH 后自动查询，无需再次输入。该记录独立于模型供应商的 key，不会改动供应商配置。
- 页面显示「已保存 API key」，不回传完整密钥；留空点「刷新」继续使用，输入新 key 点「查询」可替换，点「清除已保存 key」可删除本插件的记录。即使额度接口暂时不可达，已经保存的 key 仍会保留。
- 旧标签页的临时 key 在首次打开新版页面时自动迁移，保存成功后清除临时副本。密钥不会写入用量账本、插件源码或查询日志。凭据存储由 DSH 管理，并非浏览器 localStorage。
- 「查询／刷新」按钮使用宿主主题的前景色，浅色模式为白字，深色模式为黑字。
- 三个窗口只显示官方返回的已用百分比和重置时间；进度条按 0–100% 填充可用宽度。
- 不推算或显示美元额度。Go / Go Plus / Go Teams 的共享额度按模型折算，不能把百分比统一乘以某个固定美元数。
- 重置时间按北京时间（UTC+8）显示。
- 额度查询是只读的，不写入用量账本；消耗统计仍只来自 Session 事件。
- 401 表示 key 无效或不是 Go 订阅 key；403 表示 key 有效但无权读取该 workspace；429 表示查询过于频繁。

## 自动价格更新（0.2.11 起）

插件启动时检查 [官方 Go 模型目录](https://opencode.ai/inference/go/v1/models)，之后每 6 小时检查一次。缓存尚未过期时直接复用；遇到未知模型时额外检查，失败重试至少间隔 1 分钟。展开「模型明细」可查看价表来源、模型数量、最近检查时间，点击「更新价格」立即检查。

- 自动同步模型名称、每百万文字 token 的输入/缓存命中/输出单价、Go / Go Plus / Go Teams 月额度池，以及官方提供的峰谷倍率和上下文阶梯覆盖规则。新增模型通常无需重装插件。
- 使用无需 key 的公开接口，不读取或发送账号凭据，不产生模型调用费用。接口格式见 [官方文档](https://opencode.ai/docs/console/api/models)。只更新本插件的计价元数据，不修改 DSH 的模型配置。
- 下载有超时和体积限制，验证数据后原子写入本机缓存。断网、接口失败或仅返回模型 ID 时保留原有可用价格；没有缓存时使用内置备用表。缺少价格的调用显示「价格待补全」，缺少价格或额度池时总消耗额度显示 `--`，不会把未知模型当作免费。
- 价格缓存和各次变更版本保存在 `$DSH_HOME/storages/opencode-go-usage/pricing-catalog.json`。只有目录内容变化才新增版本；下架模型的历史价格仍保留。缓存上限 32 MiB，达到上限时保留已有数据并提示更新失败，需维护存储后重试。
- 新记录保存有效单价、各套餐额度池及价格版本。之后刷新价格不会改算这些调用；每一条调用分别按自己的金额/额度池折算，再求和。套餐切换仍可使用同一条记录保存的各套餐池。
- 0.2.10 及更早的已有模型记录沿用该版内置表和峰谷规则，避免升级改变既有金额。公开接口不提供历史价目：首次接入前的未知模型旧调用，只能按首次获取的该模型价格估算，明细中会提示；不能保证还原过去优惠活动或此前未采集的价格变化。
- 每 6 小时同步存在延迟；同步前未知的变价无法追溯。新语法或缺少必要字段时显示待补全，插件仍可能需要适配新的计价方式。关闭插件期间不更新。

内置 `prices.js` 和 `allowance.js` 保留为旧记录与离线备用，不再要求每次新增模型都改这两张表。`test-fixtures/go-models-2026-12-20.json` 仅保存公开目录的测试样本，不是生产缓存。

## 计价方式

### 总消耗额度

顶部显示：**总消耗额度 = 100% × Σ（每条调用消费金额 ÷ 当时该模型在所选套餐的月额度池）**。使用完整精度计算，最后显示两位小数。依据 [官方 Go 共享额度说明](https://opencode.ai/docs/console/go/#usage-limits)，分母来自官方目录的 `go.monthly_usage`。

默认套餐为 `go`；在 `cordis.patch.yml` 中可设置 `config: { plan: go-plus }` 或 `config: { plan: go-teams }`，再打包安装。官方百分比接口不返回套餐类型，插件不会根据 key 猜测。

累计区间采用页面设置的统计起点，不按月清零，也不限制在 100% 内。美元总金额、模型明细和每日图仍显示消费金额；下方官方 5 小时、周、月百分比独立查询，不由本机估算替代。

### 模型消费金额

单位为 **美元 / 百万 token**：

| 类别 | 使用的 token 字段 | 官方单价字段 |
|---|---|---|
| 缓存命中 | `cacheReadTokens` | `cost.text.input.cache.read` |
| 缓存未命中 / 输入 | `inputTokens` + `cacheWriteTokens` | `cost.text.input.price` |
| 输出 | `outputTokens` | `cost.text.output.price` |

费用为各类 token 乘相应有效单价后求和。按请求输入 token 总量（含缓存读写）匹配官方 `overrides`，按原始结算事件的 UTC 时间匹配 `cost.multipliers`，倍率只应用一次。解释条件数据，不执行远程代码。支持 `all / any / not / utc_days / utc_hours / context / date / timestamp` 及 `in / eq / gt / gte / lt / lte`；未知条件不会被忽略而按基础价计费。

2026-12-20 目录中，DeepSeek V4.1 Flash、V4 Pro、V4.1 Flash Fast 有工作日峰谷倍率。规则直接来自接口，今后不局限于固定模型 ID。北京时间工作日 09:00–12:00、14:00–18:00 为两倍，起点包含、终点不包含。

费用仍是估算：沿用输入 token 合并方式，未拆分缓存写入的 30 分钟/12 小时单价；事件结算时间也可能不同于服务端计费时间。其他设备、其他软件或未持久化为 DSH 会话的调用不在本机统计范围内。金额不能代替官方账单。

`test-live-pricing.mjs` 覆盖自动同步、40 个官方模型、新模型、下架模型、峰谷边界、上下文阶梯、断网/无效数据、缓存重启、逐条冻结单价与额度池、去重和路由校验；`test-pricing-client.mjs` 验证状态、手动更新和失败反馈。

## 数据来源与统计区间

- 统计区间：用户选择的起点至当前时刻，默认北京时间 **2026-11-23 00:01**。起点本身包含在统计中。
- 数据来源：DeepSeek Harness 的 Session 事件。每条带 `usage` 的 `assistant/message`，以及带 usage 流的 `assistant/attempt`，在 `request/header` 的 provider 为 `opencode-go` 时记入账本。
- 插件启动及页面刷新统计时会回填会话；按持久化版本跳过未变化的会话，补入启动后新建、继续使用或由另一 DSH 进程写入的会话。
- 实时监听当前 DSH 进程的新事件；模型归属优先采用回答自身的实际模型来源。历史扫描不会覆盖更新的实时模型选择。
- 同一事件按 `sessionId:seq` 去重；发现旧记录归属错误时追加更正，汇总只采用该事件的最新记录。
- 账本保存在 `$DSH_HOME/storages/opencode-go-usage/usage.jsonl`（默认 `~/.dsh/storages/opencode-go-usage/usage.jsonl`）。
- 所有自然日按 UTC+8 切分。

### 选择统计起点（0.2.10 起）

1. 打开 **更多 → 设置 → 用量消耗**，点击「总消耗额度」旁的「北京时间 … 起累计」。
2. 在展开的编辑框中选择日期和时间（精确到分钟，统一按北京时间解释）。
3. 点击「保存」后，页面立即重新读取总额度、美元总额、模型明细和每日图表；点击「取消」放弃未保存的修改。平时编辑框隐藏，保留紧凑布局。

设置保存到 `$DSH_HOME/storages/opencode-go-usage/settings.json`，格式为 `{ "v": 1, "startAt": "UTC ISO timestamp" }`。刷新、关闭设置页或重启 DSH 后继续使用。保存失败不会改变原起点，页面保留输入以便重试；未来时间和无效日期会被拒绝。

统计起点只筛选展示，不截断、删除或改写账本。采集与回填已不再以 11 月 23 日为硬限制，因而可以选择更早的时间，显示 DSH 仍然保留的历史调用；已删除的会话及其他软件的调用无法从本机恢复。切换范围会复用已扫描会话的版本缓存，不反复扫描未变化的文件。每日图表仍是终止日期前 7 天，在起点之前的部分显示为空。

下方官方 5 小时、周、月订阅额度按官方接口显示，不随本机统计起点变化。本机起点设置与 API key、模型提供商配置相互独立。

测试覆盖：`test-statistics-start.mjs` 验证默认值、早期会话回填、边界、范围外实时采集、重启、请求校验及保存失败完整性；`test-start-client.mjs` 验证编辑、取消、北京时间转换、错误反馈和自动刷新。

统计范围是当前 DSH 用户目录中的对话，不是 OpenCode 账号的完整账单。其他软件、其他设备、直接 API 调用和未保存为 DSH 会话的模型连接测试，不会自动进入本机对话统计；官方控制台可能包含这些消耗。

## 关闭插件

关闭该 bundle 后，设置页入口消失，实时采集停止；已有账本文件保留，重新启用后会继续读取。删除该文件并重新加载插件可清空统计。

## License

[MIT](LICENSE)
