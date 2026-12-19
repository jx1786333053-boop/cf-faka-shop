# 主题开发

CF-Faka 内置一个 Liquid 模板引擎（基于 [LiquidJS](https://liquidjs.com)），目录结构、语法与常用对象尽量和 **Shopify 主题** 保持一致。有 Shopify 主题开发经验的话基本可以直接上手。

- 在后台「主题」页上传 zip 主题包，可以先预览，确认没问题再启用。
- 启用后，前台页面由服务端用 Liquid 渲染；后台（`/admin`）不受影响。
- 主题里**缺少的页面模板会自动使用内置前台**，所以可以只做首页和商品页，订单、查询等页面继续用内置的。
- 随时可以在「主题」页切回「内置主题」（React 前台 + 拖拽装修）。

最快的上手方式：在后台点「安装示例主题」，然后「导出 zip」，在示例主题的基础上改。

## 目录结构

```
my-theme/
├── layout/
│   └── theme.liquid          # 必需：页面骨架
├── templates/
│   ├── index.liquid          # 必需：首页
│   ├── product.liquid        # 商品详情      /product/:id
│   ├── category.liquid       # 分类          /category/:id（也可以叫 collection.liquid）
│   ├── search.liquid         # 搜索结果      /search?q=
│   ├── order.liquid          # 订单详情/支付  /order/:no
│   ├── query.liquid          # 订单查询      /query
│   ├── 404.liquid            # 页面不存在
│   └── page.about.liquid     # 自定义页面    /pages/about
├── sections/                 # {% section 'name' %}，可带 {% schema %}
├── snippets/                 # {% render 'name' %}
├── assets/                   # 图片、CSS、JS、字体
├── config/
│   ├── settings_schema.json  # 主题设置的定义
│   └── settings_data.json    # 主题设置的值（导出时自动生成）
└── locales/
    └── zh-CN.default.json    # {{ 'key' | t }}
```

压缩时可以直接压缩这些目录，也可以多包一层文件夹（`my-theme/layout/...`），系统会自动识别。

限制：单个模板 / 配置文件 512 KB，单个资源文件 5 MB，主题总大小 30 MB，最多 1000 个文件。`layout`、`templates`、`sections`、`snippets`、`config`、`locales` 下不能有子目录；`assets` 可以有。

上传时会检查所有 Liquid 语法和 JSON 格式，有错误会列出具体文件和行号，主题不会被安装。

## 布局

`layout/theme.liquid` 必须输出两个变量：

```liquid
<!doctype html>
<html>
<head>
  <title>{{ page_title }} - {{ shop.name }}</title>
  {{ 'theme.css' | asset_url | stylesheet_tag }}
  {{ content_for_header }}   {# 系统需要的脚本：前台运行时、人机验证等 #}
</head>
<body>
  {% section 'header' %}
  {{ content_for_layout }}   {# 当前页面模板的内容 #}
  {% section 'footer' %}
</body>
</html>
```

模板里可以用 `{% layout 'other' %}` 换成 `layout/other.liquid`，或 `{% layout none %}` 不使用布局。

任意页面都可以加 `?view=xxx` 使用 `templates/<页面>.xxx.liquid`，例如 `/product/1?view=simple` 使用 `templates/product.simple.liquid`。

## 全局对象

所有模板、区块、片段中都可以使用：

| 对象 | 说明 |
| --- | --- |
| `shop` | `name`、`description`、`notice`（HTML）、`footer`（HTML）、`logo`、`url`、`contact_type`、`contact_is_email`、`order_expire_minutes`、`turnstile_enabled`、`payment_channels` |
| `settings` | 主题设置（`config/settings_schema.json` 定义，后台「自定义」中修改） |
| `products` | 全部上架商品（[product](#product)） |
| `categories` / `collections` | 全部分类：`id`、`name`、`icon`、`url`、`products`、`products_count` |
| `payment_channels` | 已启用的支付方式：`id`、`name`、`driver` |
| `request` | `path`、`page_type`、`origin`、`query`（地址参数，已转义）、`preview`（是否在预览中） |
| `template` | 当前模板名，如 `product`、`page.about` |
| `page_title` / `page_description` | 页面标题与描述 |
| `theme` | `id`、`name`、`version`、`author` |

### product

商品页的 `product`，以及 `products`、`category.products` 中的每一项：

| 字段 | 说明 |
| --- | --- |
| `id`、`name`（=`title`）、`url` | |
| `summary`、`description` | `description` 为 HTML，**只在商品页提供** |
| `image`（=`cover`、`featured_image`） | 封面图地址 |
| `price`、`price_min`、`price_max`、`price_varies` | 价格（单位：**分**，用 `money` 输出）；有规格时为价格区间 |
| `compare_at_price`、`on_sale` | 原价（高于售价时才有值） |
| `stock`、`available`、`unlimited` | 库存；`unlimited` 为库存充足（循环卡密 / 上游不限量） |
| `sales`、`delivery_type` | 销量；`auto` 或 `manual` |
| `category` | `id`、`name`、`url` |
| `options` | 单选规格：`id`、`name`、`price`、`stock`、`available` |
| `addons` | 多选附加项：`id`、`name`、`price`（加价）、`stock`、`available` |
| `wholesale` | 批发价：`qty`、`price` |
| `min_qty`、`max_qty`、`input_label`、`buy_prompt` | 起购 / 限购数量、买家需要填写的内容、购买提示（HTML） |

### 页面专属对象

| 页面 | 对象 |
| --- | --- |
| `product` | `product`，下单失败时的 `form`（见下文） |
| `category` | `category`（同 `collection`） |
| `search` | `search.terms`、`search.performed`、`search.results`、`search.results_count` |
| `order` | `order`、`payment`、`payment_error` |
| `query` | `query.performed`、`query.keyword`、`query.orders`、`query.need_password`、`query.error` |
| `page.*` | `page.handle` |

### order

`order_no`、`url`（带访问令牌）、`token`、`authorized`（是否有权查看卡密）、`product_name`、`product_url`、`quantity`、`unit_price`、`discount`、`total`、`contact`、`buyer_input`、`channel_id`、`channel_name`、`status`（`pending` / `paid` / `delivered` / `expired` / `failed`）、`status_label`、`pending`、`paid`、`delivered`、`expired`、`created_at`、`paid_at`、`expires_at`（毫秒时间戳）、`delivery`（全部卡密）、`cards`（逐行数组）。

未通过验证（没有带正确的 `token` 访问）时，`contact` 会打码，`delivery`、`cards`、`buyer_input` 为空。

`payment` 仅在发起支付后出现（见[支付](#支付)）：

- 扫码：`type: 'qrcode'`、`content`（二维码内容）、`url`（手机端跳转地址，可能为空）
- 链上转账：`type: 'crypto'`、`network`、`currency`、`address`、`amount`（必须精确转账的金额）、`expires_at`
- 两种都有 `qr_content`，可直接 `{{ payment.qr_content | qr_svg }}`

> **关于转义**：和 Shopify 一样，`{{ }}` 默认不转义 HTML。买家填写或上游返回的内容（`order.contact`、`order.buyer_input`、`order.delivery`、`order.cards`、`request.query`、`search.terms`、`query.keyword`、`form.values`）**已经转义过**，可以直接输出，不要再加 `| escape`。其他由你在后台填写的内容（商品名、描述等）按原样输出。

## 标签

除了 Liquid 标准标签（`if`、`for`、`assign`、`capture`、`case`、`render`、`include` 等），还支持：

| 标签 | 说明 |
| --- | --- |
| `{% section 'name' %}` | 渲染 `sections/name.liquid`，其中可使用 `section.settings`、`section.blocks` |
| `{% schema %}…{% endschema %}` | 区块的设置定义（JSON），不输出 |
| `{% stylesheet %}…{% endstylesheet %}` | 输出为 `<style>` |
| `{% javascript %}…{% endjavascript %}` | 输出为 `<script>` |
| `{% style %}…{% endstyle %}` | 同 `stylesheet`，但内容中可以使用 Liquid |
| `{% layout 'name' %}` / `{% layout none %}` | 指定布局 |
| `{% form 'type', 对象, 属性: 值 %}…{% endform %}` | 表单，见下文 |

## 表单

`{% form %}` 会生成带好 `action`、隐藏字段的 `<form>`，额外的参数会成为 HTML 属性（`class: 'x'`、`id: 'y'`、`data_foo: 1` → `data-foo="1"`）。表单内可以使用 `form.error`、`form.errors`、`form.values`（提交失败后的回填值）。

### 下单：`{% form 'checkout', product %}`

提交到 `/checkout`，成功后跳转到订单页并发起支付；失败时重新渲染商品页并带上 `form.error`。

| 字段 | 说明 |
| --- | --- |
| `quantity` | 购买数量 |
| `contact` | 联系方式（`shop.contact_is_email` 时必须是邮箱） |
| `option_id` | 规格（商品有 `options` 时必填，单选） |
| `addon_ids` | 附加项（多选，可多个同名 checkbox） |
| `buyer_input` | 买家填写的内容（`product.input_label` 不为空时必填） |
| `query_password` | 查询密码（选填） |
| `coupon` | 优惠码（选填） |
| `channel_id` | 支付方式（订单金额大于 0 时必填） |

开启了 Cloudflare Turnstile 时，验证组件会自动插入到表单末尾；想自己控制位置的话，在表单中放一个 `<div class="cf-turnstile" data-sitekey="..."></div>` 即可。

```liquid
{% form 'checkout', product, class: 'buy-form' %}
  {% if form.error != blank %}<p class="error">{{ form.error }}</p>{% endif %}
  {% for o in product.options %}
    <label><input type="radio" name="option_id" value="{{ o.id }}" {% if forloop.first %}checked{% endif %}> {{ o.name }} {{ o.price | money }}</label>
  {% endfor %}
  <input type="number" name="quantity" value="{{ form.values.quantity | default: product.min_qty }}" min="{{ product.min_qty }}">
  <input type="email" name="contact" value="{{ form.values.contact }}" required>
  {% for ch in payment_channels %}
    <label><input type="radio" name="channel_id" value="{{ ch.id }}" {% if forloop.first %}checked{% endif %}> {{ ch.name }}</label>
  {% endfor %}
  合计 <span data-faka-total>{{ product.price | money }}</span>
  <button>立即购买</button>
{% endform %}
```

### 支付：`{% form 'pay', order %}`

用于订单页的「立即支付」，可以放 `channel_id` 让买家切换支付方式。也可以直接链接到 `{{ order.url }}&pay=1`。

- 跳转型支付（易支付、支付宝网页等）会直接跳到支付页面；
- 扫码 / 链上转账会回到订单页，并提供 `payment` 对象。

### 订单查询：`{% form 'query' %}`

字段：`keyword`（订单号或联系方式）、`password`（查询密码）。结果在 `query` 对象中。

### 搜索：`{% form 'search' %}`

字段：`q`，提交到 `/search`。

## 过滤器

除 Liquid 标准过滤器外：

| 过滤器 | 说明 |
| --- | --- |
| `money` | 分 → `¥12.34`；可指定符号：`{{ x | money: '$' }}` |
| `money_without_currency` | 分 → `12.34` |
| `asset_url` | 主题资源地址：`{{ 'logo.png' | asset_url }}`（自动带版本号，修改后立即生效） |
| `stylesheet_tag` / `script_tag` | 生成 `<link>` / `<script defer>` |
| `image_url` / `img_url` | 原样返回图片地址（兼容 Shopify 写法） |
| `image_tag` | 生成 `<img loading="lazy">`，参数为属性：`{{ url | image_tag: alt: product.name }}` |
| `qr_svg` | 生成二维码 SVG：`{{ payment.qr_content | qr_svg }}` |
| `datetime` | 毫秒时间戳 → `2025-01-01 12:00:00`（北京时间）；参数 `'date'`、`'time'`、`'short'`，第二个参数为时区 |
| `t` | 多语言：`{{ 'product.stock' | t: count: 5 }}`，文案中用 `{{ count }}` 占位 |

## 主题设置

`config/settings_schema.json` 与 Shopify 格式相同：

```json
[
  { "name": "theme_info", "theme_name": "My Theme", "theme_version": "1.0.0", "theme_author": "me" },
  {
    "name": "颜色",
    "settings": [
      { "type": "color", "id": "accent", "label": "主色", "default": "#2563eb" },
      { "type": "range", "id": "radius", "label": "圆角", "min": 0, "max": 24, "step": 1, "unit": "px", "default": 12 }
    ]
  }
]
```

在模板中通过 `{{ settings.accent }}` 使用。`theme_info` 中的名称、版本、作者会显示在后台。

区块的设置写在区块文件的 `{% schema %}` 里，通过 `section.settings.xxx` 使用；`blocks` 可以在后台增删、排序、隐藏：

```liquid
<div class="slides">
  {% for block in section.blocks %}
    <a href="{{ block.settings.link }}"><img src="{{ block.settings.image }}"></a>
  {% endfor %}
</div>

{% schema %}
{
  "name": "轮播图",
  "settings": [ { "type": "checkbox", "id": "autoplay", "label": "自动播放", "default": true } ],
  "blocks": [
    {
      "type": "slide", "name": "图片",
      "settings": [
        { "type": "image_picker", "id": "image", "label": "图片" },
        { "type": "url", "id": "link", "label": "链接" }
      ]
    }
  ],
  "max_blocks": 6,
  "default": { "blocks": [ { "type": "slide" } ] }
}
{% endschema %}
```

支持的设置类型：`text`、`textarea`、`richtext` / `html`、`url`、`number`、`range`、`checkbox`、`select` / `radio`、`color`、`image_picker`（在后台上传图片）、`product`、`product_list`、`collection` / `category`、`collection_list` / `category_list`，以及用于分组说明的 `header`、`paragraph`。

`product`、`collection` 类型的值在模板中会直接变成对应的商品 / 分类对象，例如 `section.settings.category.products`。

## 前台运行时

`{{ content_for_header }}` 会引入一个很小的原生 JS（`/api/theme/runtime.js`），通过 `data-` 属性工作，主题不需要自己写脚本：

| 属性 | 作用 |
| --- | --- |
| `[data-faka-total]`、`[data-faka-unit]` | 放在下单表单内，根据规格、附加项、数量、批发价实时显示总价 / 单价 |
| `[data-faka-order-poll]` | 订单页：带 `data-order`、`data-token`、`data-status`、`data-url`，待支付 / 处理中时每 3 秒检查一次状态，变化后刷新页面 |
| `[data-faka-countdown="毫秒时间戳"]` | 倒计时 `mm:ss`，如 `{{ order.expires_at }}` |
| `[data-faka-remember]` | 带 `data-order`、`data-token`，把订单记录到本机（与内置前台的「我的订单」共用） |
| `[data-faka-recent-orders]` | 填充本机最近的订单链接列表 |
| `[data-faka-copy="文本"]` / `[data-faka-copy-target="#选择器"]` | 点击复制 |
| `[data-faka-download="#选择器"]` | 下载选择器对应元素的文本，文件名用 `data-filename` |

另外提供 `window.Faka.money()`、`Faka.recentOrders()`、`Faka.copy()` 供自定义脚本使用。

## 开发与调试

- **预览**：「主题」页点「预览」会在新窗口打开该主题（2 小时内有效，页面底部有「退出预览」）；「自定义」页右侧也有实时预览。预览时如果模板出错，会直接显示错误信息和行号。
- **在线编辑**：「编辑代码」可以直接修改模板、新建文件、上传资源，保存时检查语法（⌘S / Ctrl+S 保存）。
- **容错**：已启用的主题渲染出错时，买家会看到内置前台，不会白屏；错误会记录在日志中。
- **本地开发**：`npm run build && npm run dev:node`（或 `npx wrangler dev`）后访问对应端口。`npm run dev` 的 Vite 开发服务器只提供内置前台，看不到主题页面。

## 与 Shopify 的差异

- 没有购物车，下单是「单商品直接购买」，对应 `{% form 'checkout', product %}`。
- 金额单位为「分」，用 `money` 输出。
- 不支持 JSON 模板（`templates/*.json`）、`{% paginate %}`、`{% content_for 'blocks' %}`、主题应用扩展等较新的 Shopify 特性；区块需要在模板里用 `{% section %}` 显式引用。
- 图片地址原样输出，不做裁剪（`image_url: width: 400` 的参数会被忽略）。
