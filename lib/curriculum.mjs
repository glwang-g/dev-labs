const task = (id, stage, title, ability, brief, starter, hints, extra = {}) => ({ id, stage, title, ability, brief, starter, hints, ...extra });
export const tasks = [
  task('s0-state', 'S0', '一笔订单的状态变化', '变量与顺序执行', '先预测控制台输出，再运行对照，观察 total 的值是否随着 price 更新。', 'let price = 1200;\nlet count = 2;\nlet total = price * count;\nprice = 1500;\nconsole.log(total);', ['从第一行开始记录每个变量的值。', 'total 保存的是计算结果，还是一条会自动重算的公式？'], { kind: 'predict', expected: '2400', completion: { mode: 'direct' } }),
  task('s0-branch', 'S0', '取消订单还计费吗', '条件与业务规则', '先预测输出，再用一道选择题确认取消订单为何不计费。金额单位始终是分，无需写长解释。', "const order = { amount: 3800, status: 'cancelled' };\nlet revenue = 0;\nif (order.status === 'paid') {\n  revenue += order.amount;\n}\nconsole.log(revenue);", ['判断条件为真还是假。', '只有 paid 订单进入累加分支。'], { kind: 'predict', expected: '0', completion: { mode: 'check', question: '为什么这笔订单没有计入营业额？', choices: [{ id: 'zero', text: '因为订单金额为 0。' }, { id: 'status', text: '因为 cancelled 不等于 paid，累加分支没有执行。' }, { id: 'reset', text: '因为 += 会把 revenue 重新设为 0。' }], answer: 'status' } }),
  task('s0-transfer', 'S0', '换一组订单，自己追踪', '循环追踪 · 独立变式', '先预测最终输出，解释每一轮结束后 total 的值。这一步关闭提示和 AI；独立性仍需教师复核。', "const orders = [400, 900, 600];\nlet total = 0;\nfor (const amount of orders) {\n  if (amount >= 600) total += amount;\n}\nconsole.log(total);", [], { kind: 'predict', expected: '1500', independent: true, completion: { mode: 'explain' } }),
  task('s1-total', 'S1', '实现营业额统计', '函数、遍历与边界', '实现 totalPaid(orders)，只累计 status 为 paid 的订单金额。空数组返回 0。请保留函数名；金额为非负整数分。', 'function totalPaid(orders) {\n  // TODO：只累加已支付订单\n  return 0;\n}', ['准备一个初值为 0 的累计变量。', '逐个检查 order.status，再决定是否加上 order.amount。', '别忘了循环结束后返回累计值，以及空数组情况。'], { kind: 'function', fn: 'totalPaid', completion: { mode: 'direct' } }),
  task('s1-group', 'S1', '为客户生成对账单', '分组与数据结构', '实现 byCustomer(orders)，返回客户到已支付金额的对象，例如 {"Ada": 1200}。取消订单不应建立客户条目。客户名是任意字符串，包括 constructor 等特殊名称。', 'function byCustomer(orders) {\n  const result = Object.create(null);\n  // TODO：按 customer 分组，只统计 paid\n  return result;\n}', ['每个客户需要一个独立累计值。', '第一次遇到客户时，已有金额应视为 0。Object.create(null) 可以避免客户名与原型属性冲突。', '先过滤状态，再建立客户条目。'], { kind: 'function', fn: 'byCustomer', completion: { mode: 'check', question: '为什么这里用 Object.create(null) 建立客户字典？', choices: [{ id: 'sort', text: '这样会自动把客户按名字排序。' }, { id: 'keys', text: '避免客户名与对象原型上的内置属性冲突。' }, { id: 'save', text: '这样会自动把客户数据保存到磁盘。' }], answer: 'keys' } }),
  task('s1-transfer', 'S1', '新需求：达到门槛的订单', '需求迁移 · 独立变式', '实现 countEligible(orders, minimum)，返回 paid 且 amount 大于或等于 minimum 的订单数量。注意：返回数量，不是总金额。', 'function countEligible(orders, minimum) {\n  // TODO：返回符合条件的订单数量\n  return 0;\n}', [], { kind: 'function', fn: 'countEligible', independent: true, completion: { mode: 'explain' } }),
  task('s2-store', 'S2', '让订单跨重启保存', '模块、文件持久化与测试', '编辑 store.cjs：实现 createStore(file) 返回的 load/save。不存在的文件读取为空数组；保存 JSON 后，新实例仍能读回。损坏 JSON 应抛出错误。其他文件可阅读。', '', ['阅读 store.cjs 的接口和项目 README。', '用 node:fs 的 readFileSync/writeFileSync；只对 ENOENT 返回空数组。', '测试使用临时路径，避免把数据文件写死。'], { kind: 'project', file: 'store.cjs', completion: { mode: 'explain' } }),
  task('s2-api', 'S2', '修复订单查询接口', 'HTTP、契约与集成测试', '编辑 app.cjs：GET /orders 只返回 paid 订单；GET /summary 返回 { total: 已支付金额合计 }；未知路径返回 404，非 GET 返回 405。持久化数据从 store.load() 读取。', '', ['先阅读 createApp(store) 和现有路由。', '使用真正的状态码和 application/json 响应头。', '验收会保存新数据后再次请求，不能把响应写死。'], { kind: 'project', file: 'app.cjs', completion: { mode: 'explain' } }),
  task('s2-delivery', 'S2', '交付一次可审查的修改', 'Git、回归测试与交付说明', '保留前两项实现，在 README.md 中写清启动、测试、变更原因和验证方法。运行 npm test，查看 git diff，提交一次有意义的 commit，再提交交付说明。最终验收会重新检查持久化和 API。', '', ['先执行 npm test，修复回归。', '查看 git status 与 git diff，确认提交内容。', '用右侧 Git 操作创建提交，再提交本任务。'], { kind: 'project', file: 'README.md', independent: true, completion: { mode: 'explain' } })
];
export const stages = [
  { id: 'S0', title: '读懂程序', subtitle: '先预测，再验证', outcome: '追踪状态、条件与循环' },
  { id: 'S1', title: '解决问题', subtitle: '把需求写成可靠逻辑', outcome: '函数、集合与边界测试' },
  { id: 'S2', title: '完成交付', subtitle: '进入真实的小型工程', outcome: '文件、HTTP、测试与 Git' }
];
const basics = {
  's0-state': 'let 用来创建一个可修改的变量。= 表示把右侧计算结果存入左侧变量，* 表示乘法。程序从上到下执行，每条语句通常以分号结束。console.log(...) 将括号里的值输出。先用纸笔写下每一行执行后的值。',
  's0-branch': '对象用 { 名称: 值 } 保存一组信息，order.status 读取其中的状态。=== 比较是否相等；if 只有在条件成立时才执行花括号里的语句。+= 表示在原值上累加。',
  's0-transfer': '数组 [400, 900, 600] 保存多个值。for (const amount of orders) 会依次把每一项放进 amount，并执行循环体。>= 表示大于或等于。先分别记录每轮的 amount 与 total。',
  's1-total': '函数用 function 名称(参数) { ... } 定义，return 返回结果。orders 是调用者传入的订单数组。可以使用 for...of 遍历，if 判断状态，用变量累加。系统会多次用不同数组调用你的函数。',
  's1-group': '对象可以作为按名称查找的字典。result[customer] 读取某客户的值，result[customer] = value 写入值。Object.create(null) 创建没有原型属性的字典，避免特殊客户名与内置属性冲突。',
  's1-transfer': '函数可以接收多个参数。&& 表示两个条件都必须成立。区分统计数量和累计金额，并检查等于门槛的情形。',
  's2-store': 'require 引入模块，module.exports 导出供其他文件使用的接口。JSON.stringify 把数据变成文本，JSON.parse 把文本还原成数据。try/catch 捕获错误；不存在文件的错误码是 ENOENT，其他错误需要继续抛出。',
  's2-api': 'HTTP 请求包含方法 req.method 与路径 req.url。响应通过 res.statusCode、res.setHeader 和 res.end 返回。createApp(store) 接收存储模块，路由不需要关心文件如何保存。测试会真正发出请求，检查响应和数据变化。',
  's2-delivery': '测试用于检查修改是否破坏旧行为。git status 查看哪些文件变化；git diff 查看具体改动；commit 保存带说明的版本。这里的操作作用于单独的订单练习仓库，不是 Knowvia 平台源码。'
};
export function publicTasks() { return tasks.map(({ expected, ...item }) => { const { answer, ...completion } = item.completion; return { ...item, completion, basics: basics[item.id] }; }); }

export const clubChallenge = {
  title: '独立挑战：候补者主动取消',
  starter: 'function cancelWaiting(activity, name) {\n  return activity;\n}',
  retest: {
    title: '延迟复测：按资格补足空位',
    brief: '实现 promoteEligible(activity, eligibleNames)，返回更新后的活动对象。候补按原顺序依次检查，只有名字在 eligibleNames 中的人可以转正，直到正式名单达到容量。未转正者保持原顺序，原正式名单及容量保留。没有可转正的人或没有空位时，名单内容保持原样。资格名单的顺序不表示优先级。',
    starter: 'function promoteEligible(activity, eligibleNames) {\n  return activity;\n}'
  },
  followup: {
    title:'补练后独立复查',
    brief:'实现 promoteLimited(activity, eligibleNames, limit)。按候补原顺序将有资格的人转正，同时受空位数与本轮最大转正人数 limit 限制。所有未转正者保持相对顺序，保留原正式名单及容量。limit 为非负整数，0 表示本轮无人转正。',
    starter:'function promoteLimited(activity, eligibleNames, limit) {\n  return activity;\n}'
  }
};

export const inventoryTransfer = {
  title:'工程迁移 · 库存预留与撤销',
  brief:'实现 store.cjs 中的 createInventory。服务启动时接收各商品的库存。预留支持同一订单的多个不同商品，必须先确认全部有货，再扣减并保存订单。相同订单号和相同商品数量再次预留时返回成功且不重复扣减，商品行顺序可以不同。订单号已存在且内容不同，或订单已撤销时返回冲突。撤销释放全部商品，重复撤销不重复加回。',
  contract:'reserve(orderId, lines) 返回 201 或 409。release(orderId) 返回 200 或 404。snapshot() 返回当前库存对象。lines 由 HTTP 层校验为互不重复的商品与正整数数量。'
};

export const starterExercises = [
  {id:'variable',title:'变量与更新',brief:'先猜输出，再把加上的数改成 5，看看输出怎样变化。',code:'let score = 2;\nscore = score + 3;\nconsole.log(score);'},
  {id:'condition',title:'条件与分支',brief:'先猜输出，再换一个人数，让程序走到另一个分支。',code:"const people = 2;\nif (people < 3) {\n  console.log('有空位');\n} else {\n  console.log('已满');\n}"},
  {id:'array',title:'数组与下标',brief:'先猜会取到哪一个名字，再换一个下标运行。',code:"const names = ['小林', '阿青', '小周'];\nconsole.log(names[1]);"}
];

export const guidedPractice = {
  'signup-capacity': {
    title:'读懂报名结果',
    example:'signup',
    concept:'容量的临界条件',
    takeaway:'报完名刚好达到容量，报名仍应成功。只测已经满员的情况，会漏掉最后一个名额被误判的问题。',
    brief:'正式名单里已有阿青。规则是有空位就进正式名单，满员才进候补名单。判断小林该去哪张名单，再对照程序输出。把两种容量都试一遍。',
    options:['正式名单','候补名单'],
    cases:[
      {id:'one-seat',label:'容量为 2，还剩一个名额',capacity:2},
      {id:'full',label:'容量为 1，已经满员',capacity:1}
    ]
  },
  'cancel-counterexample': {
    title:'写出能发现错误的反例',
    example:'cancel',
    concept:'用反例检验业务规则',
    takeaway:'取消正式报名时，示例碰巧做对了。取消一个从未报名的人时仍然递补，才暴露了程序的问题。',
    brief:'正式名单有阿青、小林，候补名单有小周。只有取消报名腾出正式名额时才应递补。按规则判断后运行示例，找出哪种情景能暴露程序的错误。',
    options:['递补','不递补'],
    cases:[
      {id:'confirmed',label:'小林取消，人在正式名单',name:'小林'},
      {id:'absent',label:'小许取消，人不在任何名单',name:'小许'}
    ]
  },
  'release-regression': {
    title:'验证修复没有破坏旧规则',
    example:'release',
    concept:'重复操作的幂等性',
    takeaway:'撤销一次应归还库存，第二次应维持原库存。修复后两个情景都要检查，既要消除重复归还，也要保留首次归还。',
    brief:'预留前有 12 件库存，订单预留了 3 件。同一笔预留只应归还一次。先按规则算出撤销后的库存，再运行示例。比较撤销一次和两次的结果。',
    cases:[
      {id:'once',label:'撤销一次',repeats:1},
      {id:'twice',label:'撤销两次',repeats:2}
    ]
  },
  'repair-signup-capacity': {
    title:'修好社团报名工具',
    example:'repair',
    concept:'修复边界条件并跑回归测试',
    brief:'有空位时，小林应进入正式名单。满员时，小林应进入候补名单。修改报名条件里的比较符号，再用同一处改动验证三种情景。',
    takeaway:'修复通过了三个情景。最后一个名额可以正常报名，仍有多个名额和已经满员的情况也符合规则。',
    options:['<','<=','==='],
    cases:[{id:'capacity-suite',label:'还剩多个名额、最后一个名额、已经满员'}]
  }
};

export const onlinePracticeTrack = {
  language:'JavaScript',
  area:'调试与验证',
  exerciseIds:['signup-capacity','cancel-counterexample','release-regression'],
  repairId:'repair-signup-capacity'
};

export const inventoryRepair = {
  title:'工程排查 · 重复撤销',
  brief:'库存服务曾能运行，当前回归失败。先运行检查并读出第一条失败信息，再定位 store.cjs。补一个重复撤销的回归用例，修好并交付。',
  contract:'使用不同数量验证两次撤销只恢复一次库存，同时保留原有预留、冲突和容量规则。'
};

export const inventoryRetest = {
  title:'库存延迟复测 · 缺货后无法重试',
  brief:'客户因缺货预留失败。调低数量后用同一请求编号重试，库存已经够用，接口依然返回冲突。',
  contract:'第一次失败返回 409 并保留原库存。同编号随后可以重试。成功后相同请求只扣一次库存，内容冲突仍返回 409。'
};

export const inventoryPort = {
  title:'库存跨栈迁移 · JavaScript → Python',
  brief:'在 Python 中重建库存服务的业务逻辑。用同一组真实 HTTP 请求对照此前的 JavaScript 交付与当前实现。',
  files:['inventory.py','policy.py'],
  contract:[
    {operation:'创建库存',js:'createInventory(initial)',python:'Inventory(initial)',behavior:'从给定库存建立独立状态。'},
    {operation:'请求签名',js:'按 SKU 排列后比较内容',python:'signature(lines) → tuple',behavior:'调换请求中商品的顺序，仍视为同一笔请求。'},
    {operation:'预留',js:'reserve(id, lines)',python:'reserve(order_id, lines)',behavior:'成功返回 201。缺货返回 409，库存保持原样，编号仍可重试。已成功的编号收到不同内容时返回 409。'},
    {operation:'撤销',js:'release(id)',python:'release(order_id)',behavior:'找不到订单时返回 404。同一订单撤销多次均返回 200，库存只恢复一次。'},
    {operation:'查看库存',js:'snapshot()',python:'snapshot()',behavior:'返回此时各商品的剩余库存。'}
  ]
};
export const orderLaunchLabs = [
  {
    id:'config',
    title:'配置覆盖',
    objective:'实现默认值、环境变量覆盖和配置校验。',
    task:'修改 config.mjs。端口和文件名的约定见练习仓库 README.md。',
    example:'ORDERS_PORT=0 ORDERS_DATA_FILE=shift.json node start.mjs --check',
    verification:'分别检查默认参数、指定文件和非法端口。端口 0 在预检中仍显示为 0。'
  },
  {
    id:'diagnose',
    title:'区分启动故障',
    objective:'根据机器可读结果区分配置失败和数据失败。',
    task:'让非法配置在接触数据前失败，再用合法配置观察损坏数据。保留 Lab 1 的行为。',
    verification:'自己构造两种失败输入，检查退出码、阶段和错误类型。'
  },
  {
    id:'instances',
    title:'多实例验证',
    objective:'验证多个实例独立选取端口和数据文件，能够读取文件的变化。',
    task:'使用同一份配置实现，同时运行两个实例。每个实例读取不同的现有订单数据。',
    verification:'用实际 HTTP 请求检查各自的结果，变更一份数据后再次请求。'
  }
];

export const orderLaunchPractice = {
  'default-port':{task:'清空两个启动变量后预检，再设置 ORDERS_PORT 重做。',success:'默认端口为 4318，自定义端口只在环境变量存在时生效。'},
  'port-override':{task:'用 ORDERS_PORT=0 启动两次并记录两次实际端口。',success:'预检保留 0，启动输出报告实际端口。'},
  'invalid-port':{task:'分别预检 ORDERS_PORT=65536 和 ORDERS_PORT=1e2。',success:'两次都应报 CONFIG_PORT，且不进入存储阶段。'},
  'invalid-file':{task:'分别用带目录的名字和非 JSON 扩展名预检。',success:'两次都应报 CONFIG_DATA_FILE。'},
  'storage-phase':{task:'给自选 JSON 文件写入一个对象，再改成一个数组并比较预检结果。',success:'前者报 DATA_FORMAT，后者预检通过。'},
  'configuration-before-storage':{task:'指定损坏数据和非法文件名，随后只修正文件名再比较结果。',success:'第一次停在配置阶段，第二次才进入存储阶段。'},
  'file-override':{task:'用非默认文件名启动，再从另一个工作目录启动同一入口。',success:'两次从项目 data 目录读取同一份文件。'},
  'http-instances':{task:'为两份文件写不同订单编号，同时以动态端口启动两个进程并请求 /orders。',success:'两个端口不同，两个响应各返回自己的订单编号。'},
  'http-reload':{task:'进程保持运行，只替换其中一份文件，再请求两个实例。',success:'只有对应文件的响应改变。'}
};
export const orderApiLabs = [
  {id:'pagination',title:'新增分页',objective:'用独立路径发布分页响应，保持旧客户端响应形状。',
   example:'GET /v2/orders?limit=1&offset=0',verification:'比较默认页、下一页和非法参数。'},
  {id:'filters',title:'筛选与分页顺序',objective:'在分页前按订单状态和客户筛选，并按原始顺序输出。',
   verification:'自行构造目标客户订单被其他客户订单隔开的数据，核对第二页和总数。'},
  {id:'migration',title:'兼容迁移',objective:'用一份实现同时满足新版客户端和已登记的旧版契约。',
   verification:'使用真实 HTTP 请求验证两代客户端及跨请求的数据更新。'}
];

export const orderApiPractice = {
  'service-start':'使用 ORDERS_PORT=0 启动练习，检查 Node.js 能加载 app.mjs，且输出包含实际端口。',
  'legacy-list':'构造已支付和已取消交错的三笔订单，核对旧客户端仍收到原始数组。',
  'legacy-filter':'用两位客户和相同金额的订单验证旧列表按客户名筛选。',
  'legacy-summary':'对照筛选与未筛选的请求，验证旧汇总始终累计所有已支付订单。',
  'page-first':'以每页两条请求第一页，分别判断 data 的长度和分页前的总数。',
  'page-next':'让相邻页面各含不同的订单号，再验证偏移没有重复取首条。',
  'page-filter-first':'把其他客户的订单插在两笔目标订单之间，构造目标客户第二页。',
  'page-default':'省略分页参数，分别核对默认页宽、偏移和总数。',
  'page-no-customer':'筛选不存在的客户，连续请求首页和第二页对比总数。',
  'page-past-end':'用偏移等于总数和大于总数分别验证空页。',
  'page-invalid-limit':'分别请求零、负数和小数页宽，确认识别非法输入。',
  'page-invalid-offset':'用负数与小数偏移试验参数校验。',
  'page-wide-limit':'比较页宽 100 与 101 的状态码。',
  'page-unsafe-offset':'比较安全整数上界与超出上界时的处理。',
  'missing-route':'请求不存在的新版资源，核对不会落入旧版列表。',
  'invalid-method':'对新版列表发送 POST 与 GET，分别检查方法错误和正常结果。',
  'read-updated-summary':'在服务运行期间加入一笔已支付订单，再读取旧汇总。',
  'read-updated-page':'在服务运行期间加入订单，再对照首页数据和总数。'
};
export const orderFileLabs = [
  {id:'read',title:'读取两代订单格式',objective:'旧数组和有序索引产生相同的订单响应。',example:'先用 GET /orders 验证旧文件，再把同一批记录换成有序索引。'},
  {id:'migrate',title:'预览与切换',objective:'按源摘要迁移并保存可验证的备份。',verification:'比较预览前后的文件内容，再核对重复迁移。'},
  {id:'recover',title:'恢复迁移前版本',objective:'拒绝过期写入和损坏的备份，恢复后通过实际 HTTP 验证。',verification:'自己构造目标文件被修改以及备份损坏的情形。'}
];

export const orderFilePractice = {
  'legacy-http':'准备一份旧数组，包含两个消费顺序不同的订单，核对 HTTP 返回顺序。',
  'indexed-http':'用数字顺序与索引键顺序不同的文件验证读取严格依赖 orderIds。',
  'invalid-index':'构造索引少一条或指向错误订单的文档，确认 HTTP 报错。',
  'empty-index':'把空数组转成空索引，比较迁移前后 HTTP 响应。',
  'invalid-json':'比较无效 JSON 文本和语法正确但业务结构错误的 JSON。',
  'readonly-preview':'比较预览前后的文件字节和目录内容。',
  'stale-migration':'预览后换入另一份有效文件，再尝试使用旧摘要迁移。',
  'atomic-migration':'迁移带有三个乱序编号的旧文件，核对原文件备份摘要。',
  'repeat-migration':'对已迁移文件重新预览和执行，核对内容和备份文件数量。',
  'reject-stale-recovery':'迁移完成后修改当前文件，使用修改前的摘要尝试恢复。',
  'reject-corrupt-backup':'在同名备份中写入另一份有效的旧文件，核对恢复会先比较摘要。',
  'recover-http':'恢复正确备份后用 HTTP 比较原始订单顺序和全部字段。'
};
export const orderTraceLabs = [
  {id:'events',title:'关联响应与请求事件',objective:'将响应标识关联到规范化事件，并避开业务字段。',example:'请求 /orders?customer=Ada 后，用响应头核对 logs。'},
  {id:'readiness',title:'区分存活与就绪',objective:'保留 /health 的语义，依据文件是否可读及有效决定 /ready。',verification:'损坏并修复订单文件，比较两个端点的状态以及日志分类。'},
  {id:'lookup',title:'按标识定位故障',objective:'控制日志数量，在真实运行后定位一个请求。',verification:'构造连续请求和存储失败，验证新旧请求的保留顺序。'}
];

export const orderTracePractice = {
  'service-start':'使用 ORDERS_PORT=0 启动，确认服务报告实际端口。',
  'http-business':'核对已支付与已取消订单下旧接口的响应。',
  'trace-id':'连续发出两次请求，对照响应标识与各自日志。',
  'trace-fields':'使用带查询字段和自定义请求标识的请求，检查日志只含约定字段。',
  'trace-outcomes':'分别构造成功、未知路由和存储故障，核对状态与分类。',
  'health-versus-ready':'损坏订单文件后分别请求 /health 和 /ready。',
  'readiness-recovery':'恢复文件后再次检查就绪，同时核对真实订单响应。',
  'retention-limit':'记录超过 20 次请求，核对保留条数与顺序。',
  'lookup-trace':'按响应标识查找一个存储失败，随后确认一个旧标识已被淘汰。',
  'restart-journal':'重启服务并再次请求，确认日志继续保留旧请求。',
  'invalid-order-record':'使用语法正确但字段无效的 JSON，查看是否仍被视为就绪。',
  'storage-path-error':'用同名目录代替订单文件，验证不能读取时的就绪和日志状态。'
};

export const orderWriteLabs = [
  {id:'submit',title:'保存订单与回执',objective:'校验写入输入，并将订单和请求回执放在同一次保存。',example:'用有效的 Idempotency-Key 和 JSON 发 POST /orders，再通过 GET /orders 检查结果。'},
  {id:'replay',title:'重放成功与拒绝冲突',objective:'在原订单存在时复用响应，守住同键不同内容的冲突边界。',verification:'准备两种等价请求和一份不同内容，核对状态码、响应头及订单数量。'},
  {id:'concurrent',title:'并发写入与故障后的重试',objective:'让并行写入按顺序提交，并让一次失败后的有效请求继续。',verification:'自己设计同键与不同键的并发组合，重启后再次核对回执。'}
];

export const orderWritePractice = {
  'service-start':'使用 ORDERS_PORT=0 启动，确认端口输出和 GET /orders 均可用。',
  'input-validation':'试验缺少键、额外订单字段和超过安全整数的金额，再确认列表仍为空。',
  'first-write':'提交自己的订单，比较 201 的订单编号和 GET /orders 的记录编号。',
  'atomic-ledger':'检查 data/orders.json，验证每条回执的下标都指向对应订单。',
  'same-key-replay':'重新排列 JSON 字段并为客户名增加空白，使用同一个键提交两次。',
  'key-conflict':'使用同一个键提交两笔客户相同、金额不同的订单，检查初次记录仍在。',
  'concurrent-writes':'同时提交四个同键请求，比较返回的订单编号和重放标识。',
  'no-lost-writes':'同时提交三个不同键，核对每个编号及对应回执都已保存。',
  'retry-after-failure':'临时移开账本并用同名目录代替，恢复账本后使用同一个键重试。',
  'restart-replay':'写入后退出服务，重新启动并重试原请求，再核对 201 和原订单编号。',
  'competing-payloads':'同时用同一个键提交不同金额，核对其中一个成为唯一可重放的结果。',
  'exercise-runtime':'检查服务能否响应 GET /orders，再发一条 POST 并查看对应账本。'
};

export const orderLifecycleLabs=[
 {id:'transition',title:'执行合法状态流转',objective:'明确每种动作允许的起始状态，并构造能区分合法与非法动作的请求。',example:'先读取 order-1 的版本，再提交 capture。'},
 {id:'version',title:'处理过期版本和并行请求',objective:'拒绝过期版本，在同一版本的竞争中只接受一次写入。',verification:'用两个客户端提交同一版本，自行核对响应与最终状态。'},
 {id:'audit',title:'重放历史并识别损坏',objective:'从有序事件重建状态，识别历史与账本状态的差异。',verification:'设计完整的状态路径，重启后核对事件，再尝试交换历史顺序。'}
];

export const orderLifecyclePractice={
 'service-start':'使用 ORDERS_PORT=0 启动，读取 order-1 的状态与版本。',
 'route-contract':'分别请求缺少的订单、非法路由和不允许的方法，核对状态码。',
 'allowed-moves':'用不同订单分别完成支付和取消，核对每次变更返回的事件。',
 'command-validation':'分别发送负版本、字符串版本和未知动作，确认订单状态没有改变。',
 'illegal-transition':'对未支付订单退款，对已取消订单支付，核对两次都不会增加版本。',
 'stale-version':'先支付，再用旧版本发取消，确认返回 VERSION_CONFLICT 且保留已支付状态。',
 'parallel-version':'让两个客户端同时使用版本 0 提交不同动作，确认只有一个成功。',
 'persisted-pair':'对照账本当前状态和有序事件，逐笔核对版本及事件数。',
 'audit-rebuild':'选择一笔完成两次变更的订单，重放事件并核对完整历史。',
 'restart-audit':'重启服务，对照重启前后的状态版本与审计历史。',
 'corrupt-audit':'篡改一个历史事件的起始状态或版本，确认审计响应拒绝它。',
 'retention-audit':'保留有效历史但改变账本的最终状态，确认审计能识别差异。',
 'refund-race':'支付后并行提交两条同版本退款命令，检查冲突响应和退款事件数。',
 'exercise-runtime':'查看订单服务能否启动，再读取一笔订单确认接口返回有效 JSON。'
};

export const orderBatchLabs=[
 {id:'preview',title:'只读预览批量变更',objective:'收集每笔订单的当前状态和变更，返回稳定的预览摘要。',example:'用两个待处理订单预览支付和取消，再比较预览前后的状态。'},
 {id:'commit',title:'整批提交与失败回滚',objective:'提交时重新核对预览及版本，将所有状态和事件作为一个账本保存。',verification:'设计第二条命令失败的批次，确认第一笔未发生修改。'},
 {id:'overlap',title:'处理重叠批次与重启',objective:'验证重叠批次只有一个成功，同时观察另一批的独有订单和审计历史。',verification:'分别构造有共同订单和没有共同订单的并行批次。'}
];

export const orderBatchPractice={
 'service-start':'使用 ORDERS_PORT=0 启动，确认可以读取默认订单。',
 'read-only-preview':'两次预览同一批次，核对摘要和账本内容是否一致。',
 'invalid-preview':'用重复订单、过期版本和未知订单分别试验预览，核对错误所在命令。',
 'atomic-commit':'提交一个有两条命令的预览，核对两笔状态和各自的审计事件。',
 'no-partial-write':'预览后先改动批次的第二笔订单，再提交之前的预览，确定第一笔保持原样。',
 'preview-binding':'保留有效预览摘要，但交换两个命令的顺序，确认服务拒绝提交。',
 'overlapping-batches':'同时提交两个含共同订单的预览，核对失败批次独有订单没有改变。',
 'disjoint-batches':'同时提交不含共同订单的批次，检查两批结果与各自的审计记录。',
 'restart-audit':'重启订单服务，读取全部已变更订单并核对版本及事件。',
 'refund-batch':'对同批两笔已支付订单退款，重启后再次核对每笔订单的两个事件。',
 'refund-overlap-setup':'先为共同订单完成支付并核对版本，再用两个重叠批次竞争退款。',
 'exercise-runtime':'验证服务能启动和读取，再逐步检查预览及写入请求。'
};

export const orderReconciliationLabs=[
 {id:'match',title:'分类订单和付款差异',objective:'校验两份快照并区分缺款、重复结算和孤立付款。',example:'在待处理订单和已付款订单中各加入一笔付款，比较分类。'},
 {id:'summarize',title:'生成稳定的整数金额报告',objective:'按稳定规则输出金额差异和快照摘要。',verification:'用顺序不同的相同数据、以及合计超过安全整数的数据验算。'},
 {id:'persist',title:'保存对账报告并识别过期',objective:'让报告只绑定原始输入，验证替换快照、损坏文件和重启的表现。',verification:'分别修改一侧输入，检查已保存报告、预览及更新后的报告。'}
];

export const orderReconciliationPractice={
 'service-start':'使用 ORDERS_PORT=0 启动，验证对账预览端点返回 JSON。',
 'classify-differences':'自己构造只有一条付款、没有订单以及同时存在两条付款的三个订单号。',
 'duplicate-identities':'先重复付款标识，再为同一订单使用两个不同付款标识，对照两种情况。',
 'safe-totals':'用每笔金额合法但合计超过安全整数的订单，检查精确十进制合计。',
 'stable-report':'打乱两侧输入顺序，再比较预览的差异、摘要和金额。',
 'snapshot-binding':'保存报告，只替换一个输入快照，比对旧报告来源摘要和新的预览。',
 'invalid-preserves-report':'用损坏快照尝试发布，再还原输入并确认保存的报告没有被替换。',
 'restart-report':'重启后回读同一个报告，核对输入过期标识和完整差异。',
 'independent-differences':'让同额重复付款和已退款订单同时出现，核对两个原因仍分别成立。',
 'exercise-runtime':'验证对账服务能读取两边输入，再检查报表形状及错误码。'
};

export const inventoryRustLabs=[
 {id:'model',title:'用类型建模库存与业务失败',objective:'用结构体与 Result 表达库存和原子扣减。',example:'先预留两个商品，其中一个缺货，再核对两个库存是否保留。'},
 {id:'contract',title:'实现请求重放和冲突契约',objective:'用有序的订单明细标识请求，区分重试与冲突。',verification:'自行交换商品顺序再修改其中一个数量，核对状态码及库存。'},
 {id:'transfer',title:'撤销、独立验收与交付',objective:'处理释放状态，提交覆盖业务约束的 Rust 单元测试。',verification:'构造夹有失败和重复撤销的多订单序列，比较两端的库存。'}
];

export const orderOutboxLabs=[
 {id:'identity',title:'事件身份与重复消费',objective:'用事件编号和订单版本区分新事件、重放和冲突。',
  example:'提交支付事件，再用原编号发送相同事件和不同类型的事件，比较 HTTP 结果。'},
 {id:'dispatch',title:'按订单投递与退避重试',objective:'一次处理一个到期事件，失败只阻塞同订单的后续版本。',
  verification:'安排两个订单，主动拒绝第一笔投递，自己选择时点核对另一个订单和再次投递。'},
 {id:'recover',title:'重启恢复与 Git 交付',objective:'利用持久化队列与接收回执恢复一次状态不明确的投递。',
  verification:'自行组合故障和重启，写下预期的事件顺序，再核对两个持久化文件。'}
];

export const orderOutboxPractice={
 'service-start':'在 Lab 中运行 node start.mjs，检查本机端口和启动回执。',
 'event-identity':'发送新事件、相同编号和相同内容、相同编号但不同内容三个请求，对照状态码与队列长度。',
 'event-version':'用不同事件编号发送同订单的旧版本，再用另一订单提交相同版本。',
 'retry-backoff':'在时钟 100 开始投递，用拒收模拟一次失败，分别在 1099 和 1100 检查可投递事件。',
 'order-sequence':'排入同订单两个版本和第二个订单的事件，检查第一个版本重试期间实际前进的是哪一个事件。',
 'acknowledgement-identity':'让接收方返回成功状态但附上另一个事件编号，观察发送方为何还要重试。',
 'acknowledgement-lost':'让接收方保存后断开连接，同时查看接收回执与发送方队列中的状态。',
 'restart-delivery':'保留 data 目录重启服务，确认下一次尝试时间仍有效，再继续投递。',
 'retention-backoff':'连续制造两次失败，比较第一次与第二次延迟，并核对另一订单的回执。',
 'receiver-dedupe':'在接收方已保存但发送方尚未确认时重发同一事件，核对最终回执的数量与顺序。',
 'exercise-runtime':'查阅启动输出，手动验证发送和接收端能处理 JSON，再检查 data 目录。'
};

export const inventoryRustPractice={
 'rust-toolchain':'运行 rustc --version 和 cargo --version，确认提供 Rust 1.85 或以上的工具链。',
 'rust-build':'运行 cargo build --locked --offline，检查编译器指向 inventory.rs 的错误。',
 'learner-tests':'在 inventory.rs 的 #[cfg(test)] 模块添加至少一个具名测试，先复现缺陷再验证修订。',
 'rust-http':'在 Lab 中编译并启动 Node HTTP 适配器，再读取 /stock 检查运行回执。',
 'inventory-atomic':'构造一个可扣减商品和一个缺货商品，验证失败后的完整库存。',
 'inventory-identity':'换序重送相同订单，再修改数量重送，比较两次状态码。',
 'inventory-release':'成功预留后连续撤销两次，核对库存只恢复一次。',
 'inventory-independent':'交替预留与释放两个订单，加入多商品失败和同编号重试。',
 'inventory-retention':'用未登记的商品做失败尝试，再用同一订单编号改成可成功的请求。'
};

// Direct entry for experienced engineers. Independent tasks use their own source and evidence.
export const rustPiLabs = [
 {id:'loop', title:'文件读到了，模型知道吗？', kind:'训练', before:'文件可读时，修复前的示例给模型发送的第二次请求中，依次有哪些消息？',
  predictionChoices:[{id:'user',label:'User'},{id:'user-call',label:'User → Call'},{id:'user-call-result',label:'User → Call → Result'}],
  predictionAnswer:'user-call',
  brief:'跟踪脚本化模型的两次请求。修复 run，让 read 产生的内容或错误连同原调用 ID 进入下一次请求。验收输出会打印真实请求历史。',
  rust:'Java 里可以用 sealed interface 表示不同消息。这里用 enum 表达消息类型，Vec<Message> 持有历史，Provider 用 &[Message] 借用它。',
  hints:['查看第二次请求中最后一条消息的类型。','区分 request 的所有者和 id 引用的生命周期。','调用模型之前检查 history 中 Call 和 Result 的相对位置。']},
 {id:'batch', title:'独立考核 · 乱序完成的工具调用', kind:'独立考核', requires:'loop',
  before:'哪个标识能在完成顺序改变后保留调用与结果的对应关系？',
  brief:'实现 assemble。按原请求顺序关联成功和失败的结果；拒绝缺失、重复及未知 ID。自行决定是否需要临时索引。',
  rust:'集合、迭代器、错误契约'},
 {id:'replay', title:'重启后还需要执行哪些调用？', kind:'训练', before:'如果完成事件重复写入，恢复时会留下哪些待办？',
  brief:'实现 pending_after_restart，从磁盘重新读取调用日志。保留待办顺序，区分不存在的日志和损坏的日志，错误须包含行号。',
  rust:'读日志时，用 Result 区分缺失文件和损坏记录。留意从一行字符串借来的 &str 何时需要变成拥有数据的 String。', hints:['分别记录首次调用的顺序和已完成的 ID。','只在文件不存在时返回空会话。','重复 DONE 的效果应与一次相同。']},
 {id:'stream', title:'取消时，最后一个片段去了哪里？', kind:'训练', before:'一个片段已发起请求却尚未返回时，用户点击取消，会发生什么？',
  brief:'实现异步文本收集函数。保留正常拼接和提供方错误，处理首次请求前与等待期间的取消。在此契约中，等待中的 Future 就绪后检查取消。',
  rust:'从 Java 的 Future.cancel 想起：这里谁设置取消标记？谁在 await 前后读取它？画出这两个动作的先后顺序。', hints:['画出 await 前和 await 后的两次状态。','取消要与正常流结束有不同返回值。','用 Pending → 取消 → Ready 的顺序复现。']},
 {id:'tail', title:'Pi 源码修复 · 被空行吞掉的输出', kind:'工程实战', before:'50 KB 限制截断一行 UTF-8 文本时，末尾空行会怎样影响字节预算？',
  brief:'在 Pi Rust 移植的 truncate_tail 原始缺陷代码上修复回归。检查 LF、CRLF、多字节字符、行数与字节数。把修复定位到上游源码中的同名函数。',
  rust:'字符串切片、UTF-8 与回归测试',
  hints:['查看倒序扫描遇到第一条空行后 kept 的内容。','保留换行符也要消耗字节。','对照已有的 UTF-8 后缀截取函数。']},
 {id:'retest', title:'延迟复测 · 丢弃旧尝试的迟到结果', kind:'延迟复测', requires:'batch', delayDays:7,
  before:'同一调用重试后，哪个结果可以交给模型？', brief:'实现 settle。处理同一调用的多次尝试和迟到事件；当前尝试重复或缺失时返回错误。',
  rust:'复合标识、状态一致性'}
];
