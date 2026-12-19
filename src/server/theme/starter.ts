/**
 * 内置示例主题「Starter」：在后台「主题」页一键安装，导出 zip 即可作为开发新主题的起点。
 * 覆盖全部页面模板、区块设置（含 blocks）、多语言与前台运行时的用法。
 */
const f = String.raw;

export const STARTER_THEME: Record<string, string> = {
  /* ============================== config ============================== */
  "config/settings_schema.json": f`[
  {
    "name": "theme_info",
    "theme_name": "Starter",
    "theme_version": "1.0.0",
    "theme_author": "CF-Faka"
  },
  {
    "name": "颜色与样式",
    "settings": [
      { "type": "color", "id": "color_accent", "label": "主色", "default": "#2563eb" },
      { "type": "color", "id": "color_price", "label": "价格颜色", "default": "#e11d48" },
      { "type": "color", "id": "color_background", "label": "页面背景", "default": "#f5f6f8" },
      { "type": "range", "id": "radius", "label": "圆角", "min": 0, "max": 24, "step": 1, "unit": "px", "default": 14 },
      {
        "type": "select", "id": "font", "label": "字体",
        "options": [ { "value": "sans", "label": "无衬线" }, { "value": "serif", "label": "衬线" }, { "value": "rounded", "label": "圆体" } ],
        "default": "sans"
      }
    ]
  },
  {
    "name": "商品卡片",
    "settings": [
      { "type": "range", "id": "grid_columns", "label": "每行数量（电脑端）", "min": 2, "max": 5, "step": 1, "default": 4 },
      {
        "type": "select", "id": "image_ratio", "label": "图片比例",
        "options": [ { "value": "1/1", "label": "1 : 1" }, { "value": "4/3", "label": "4 : 3" }, { "value": "16/9", "label": "16 : 9" } ],
        "default": "4/3"
      },
      { "type": "checkbox", "id": "show_stock", "label": "显示库存", "default": true },
      { "type": "checkbox", "id": "show_sales", "label": "显示销量", "default": false }
    ]
  },
  {
    "name": "页脚",
    "settings": [
      { "type": "textarea", "id": "footer_text", "label": "页脚文字", "info": "留空时使用系统设置中的页脚", "default": "" }
    ]
  }
]
`,
  "config/settings_data.json": f`{
  "current": {
    "sections": {
      "header": {
        "settings": { "show_search": true },
        "blocks": [
          { "type": "link", "settings": { "label": "首页", "url": "/" } },
          { "type": "link", "settings": { "label": "订单查询", "url": "/query" } },
          { "type": "link", "settings": { "label": "关于我们", "url": "/pages/about" } }
        ]
      }
    }
  }
}
`,

  /* ============================== locales ============================== */
  "locales/zh-CN.default.json": f`{
  "general": {
    "search": "搜索",
    "search_placeholder": "搜索商品",
    "back_home": "返回首页",
    "all": "全部"
  },
  "product": {
    "sold_out": "已售罄",
    "in_stock": "库存充足",
    "stock": "库存 {{ count }}",
    "sales": "已售 {{ count }}",
    "buy_now": "立即购买",
    "empty": "暂无商品"
  },
  "order": {
    "title": "订单详情",
    "query": "订单查询"
  }
}
`,

  /* ============================== layout ============================== */
  "layout/theme.liquid": f`<!doctype html>
<html lang="zh-CN">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>{% if page_title != shop.name %}{{ page_title }} - {% endif %}{{ shop.name }}</title>
  <meta name="description" content="{{ page_description | escape }}">
  {%- if shop.logo != blank %}<link rel="icon" href="{{ shop.logo }}">{% endif %}
  {%- case settings.font -%}
    {%- when 'serif' -%}{%- assign font_stack = '"Noto Serif SC", "Songti SC", Georgia, serif' -%}
    {%- when 'rounded' -%}{%- assign font_stack = 'ui-rounded, "PingFang SC", "Hiragino Maru Gothic ProN", system-ui, sans-serif' -%}
    {%- else -%}{%- assign font_stack = 'system-ui, -apple-system, "PingFang SC", "Microsoft YaHei", sans-serif' -%}
  {%- endcase %}
  <style>
    :root {
      --accent: {{ settings.color_accent | default: '#2563eb' }};
      --price: {{ settings.color_price | default: '#e11d48' }};
      --bg: {{ settings.color_background | default: '#f5f6f8' }};
      --radius: {{ settings.radius | default: 14 }}px;
      --font: {{ font_stack }};
      --cols: {{ settings.grid_columns | default: 4 }};
      --ratio: {{ settings.image_ratio | default: '4/3' }};
    }
  </style>
  {{ 'theme.css' | asset_url | stylesheet_tag }}
  {{ content_for_header }}
</head>
<body class="page-{{ request.page_type }}">
  {% section 'header' %}
  <main class="container main">
    {{ content_for_layout }}
  </main>
  {% section 'footer' %}
</body>
</html>
`,

  /* ============================== sections ============================== */
  "sections/header.liquid": f`<header class="site-header">
  <div class="container header-inner">
    <a href="/" class="brand">
      {%- if shop.logo != blank -%}<img src="{{ shop.logo }}" alt="{{ shop.name | escape }}">{%- endif -%}
      <span>{{ shop.name }}</span>
    </a>
    {%- if section.settings.show_search -%}
    {% form 'search', class: 'header-search' %}
      <input type="search" name="q" value="{{ request.query.q }}" placeholder="{{ 'general.search_placeholder' | t }}" aria-label="{{ 'general.search' | t }}">
    {% endform %}
    {%- endif -%}
    <nav class="nav">
      {%- for block in section.blocks -%}
        <a href="{{ block.settings.url }}"{% if request.path == block.settings.url %} class="active"{% endif %}>{{ block.settings.label }}</a>
      {%- endfor -%}
    </nav>
  </div>
</header>

{% schema %}
{
  "name": "页头",
  "settings": [
    { "type": "checkbox", "id": "show_search", "label": "显示搜索框", "default": true }
  ],
  "blocks": [
    {
      "type": "link",
      "name": "导航链接",
      "settings": [
        { "type": "text", "id": "label", "label": "文字", "default": "链接" },
        { "type": "url", "id": "url", "label": "地址", "default": "/" }
      ]
    }
  ],
  "max_blocks": 8
}
{% endschema %}
`,
  "sections/hero.liquid": f`{%- assign title = section.settings.title | default: shop.name -%}
{%- assign subtitle = section.settings.subtitle | default: shop.description -%}
<section class="hero hero-{{ section.settings.align }}{% if section.settings.image != blank %} hero-image{% endif %}"
  {%- if section.settings.image != blank %} style="background-image:linear-gradient(rgba(0,0,0,.45),rgba(0,0,0,.45)),url('{{ section.settings.image }}')"{% endif %}>
  <h1>{{ title }}</h1>
  {%- if subtitle != blank %}<p>{{ subtitle }}</p>{% endif %}
  {%- if section.settings.button_text != blank %}
    <a class="btn btn-light" href="{{ section.settings.button_url | default: '#products' }}">{{ section.settings.button_text }}</a>
  {%- endif %}
</section>

{% schema %}
{
  "name": "横幅",
  "settings": [
    { "type": "text", "id": "title", "label": "标题", "info": "留空时显示店铺名称" },
    { "type": "textarea", "id": "subtitle", "label": "副标题", "info": "留空时显示店铺简介" },
    { "type": "image_picker", "id": "image", "label": "背景图" },
    {
      "type": "select", "id": "align", "label": "对齐",
      "options": [ { "value": "left", "label": "左对齐" }, { "value": "center", "label": "居中" } ],
      "default": "left"
    },
    { "type": "text", "id": "button_text", "label": "按钮文字", "default": "开始选购" },
    { "type": "url", "id": "button_url", "label": "按钮链接", "default": "#products" }
  ]
}
{% endschema %}
`,
  "sections/announcement.liquid": f`{%- assign text = section.settings.text | default: shop.notice -%}
{%- if text != blank -%}
<div class="notice">
  {% render 'icon', name: 'megaphone' %}
  <div class="rte">{{ text }}</div>
</div>
{%- endif -%}

{% schema %}
{
  "name": "公告",
  "settings": [
    { "type": "richtext", "id": "text", "label": "公告内容", "info": "支持 HTML；留空时显示系统设置中的公告" }
  ]
}
{% endschema %}
`,
  "sections/features.liquid": f`{%- if section.blocks.size > 0 -%}
<section class="features">
  {%- for block in section.blocks -%}
  <div class="feature">
    <span class="feature-icon">{% render 'icon', name: block.settings.icon %}</span>
    <div>
      <strong>{{ block.settings.title }}</strong>
      <p>{{ block.settings.text }}</p>
    </div>
  </div>
  {%- endfor -%}
</section>
{%- endif -%}

{% schema %}
{
  "name": "服务保障",
  "blocks": [
    {
      "type": "item",
      "name": "卖点",
      "settings": [
        {
          "type": "select", "id": "icon", "label": "图标",
          "options": [
            { "value": "zap", "label": "闪电" }, { "value": "shield", "label": "盾牌" },
            { "value": "headphones", "label": "耳机" }, { "value": "clock", "label": "时钟" }, { "value": "package", "label": "包裹" }
          ],
          "default": "zap"
        },
        { "type": "text", "id": "title", "label": "标题", "default": "卖点" },
        { "type": "text", "id": "text", "label": "说明", "default": "" }
      ]
    }
  ],
  "max_blocks": 4,
  "default": {
    "blocks": [
      { "type": "item", "settings": { "icon": "zap", "title": "自动发货", "text": "付款成功后秒发卡密" } },
      { "type": "item", "settings": { "icon": "shield", "title": "安全支付", "text": "多种支付方式可选" } },
      { "type": "item", "settings": { "icon": "headphones", "title": "售后无忧", "text": "遇到问题随时联系" } }
    ]
  }
}
{% endschema %}
`,
  "sections/product-grid.liquid": f`<section class="block" id="products">
  {%- if section.settings.title != blank %}<h2 class="block-title">{{ section.settings.title }}</h2>{% endif %}

  {%- if section.settings.category -%}
    {%- assign list = section.settings.category.products -%}
  {%- else -%}
    {%- if section.settings.show_categories and categories.size > 1 -%}
    <div class="pills">
      <a href="/" class="pill active">{{ 'general.all' | t }}</a>
      {%- for c in categories -%}<a href="{{ c.url }}" class="pill">{{ c.name }}</a>{%- endfor -%}
    </div>
    {%- endif -%}
    {%- assign list = products -%}
  {%- endif -%}

  {%- assign limit = section.settings.limit | default: 0 -%}
  {%- if limit > 0 -%}{%- assign list = list | slice: 0, limit -%}{%- endif -%}
  {% render 'product-grid', products: list, settings: settings %}
</section>

{% schema %}
{
  "name": "商品列表",
  "settings": [
    { "type": "text", "id": "title", "label": "标题", "default": "全部商品" },
    { "type": "collection", "id": "category", "label": "只显示某个分类", "info": "不选则显示全部商品" },
    { "type": "checkbox", "id": "show_categories", "label": "显示分类切换", "default": true },
    { "type": "range", "id": "limit", "label": "最多显示（0 为不限）", "min": 0, "max": 48, "step": 4, "default": 0 }
  ]
}
{% endschema %}
`,
  "sections/footer.liquid": f`<footer class="site-footer">
  <div class="container">
    {%- assign text = settings.footer_text | default: shop.footer -%}
    {%- if text != blank -%}<div class="rte">{{ text }}</div>{%- endif -%}
    <p class="muted">© {{ 'now' | date: '%Y' }} {{ shop.name }}{% if section.settings.show_powered %} · Powered by CF-Faka{% endif %}</p>
  </div>
</footer>

{% schema %}
{
  "name": "页脚",
  "settings": [
    { "type": "checkbox", "id": "show_powered", "label": "显示 Powered by", "default": true }
  ]
}
{% endschema %}
`,

  /* ============================== snippets ============================== */
  "snippets/product-grid.liquid": f`{%- if products.size > 0 -%}
<div class="grid">
  {%- for product in products -%}
    {% render 'product-card', product: product, settings: settings %}
  {%- endfor -%}
</div>
{%- else -%}
<div class="empty">{{ 'product.empty' | t }}</div>
{%- endif -%}
`,
  "snippets/product-card.liquid": f`<a class="card product-card{% unless product.available %} is-soldout{% endunless %}" href="{{ product.url }}">
  <div class="product-media">
    {%- if product.image != blank -%}
      {{ product.image | image_url | image_tag: alt: product.name }}
    {%- else -%}
      <div class="placeholder">{% render 'icon', name: 'package' %}</div>
    {%- endif -%}
    {%- unless product.available %}<span class="badge badge-dark">{{ 'product.sold_out' | t }}</span>{% endunless -%}
    {%- if product.on_sale and product.available %}<span class="badge badge-accent">特价</span>{% endif -%}
  </div>
  <div class="product-body">
    <h3>{{ product.name }}</h3>
    {%- if product.summary != blank %}<p class="muted clamp">{{ product.summary }}</p>{% endif %}
    <div class="product-foot">
      {% render 'price', product: product %}
      <span class="muted small">
        {%- if settings.show_stock -%}
          {%- if product.unlimited -%}{{ 'product.in_stock' | t }}{%- elsif product.available -%}{{ 'product.stock' | t: count: product.stock }}{%- endif -%}
        {%- endif -%}
        {%- if settings.show_sales and product.sales > 0 %} · {{ 'product.sales' | t: count: product.sales }}{% endif -%}
      </span>
    </div>
  </div>
</a>
`,
  "snippets/price.liquid": f`<span class="price">
  {{- product.price | money -}}
  {%- if product.price_varies %}<small> 起</small>{% endif -%}
  {%- if product.compare_at_price > 0 %} <s>{{ product.compare_at_price | money }}</s>{% endif -%}
</span>
`,
  "snippets/icon.liquid": f`{%- case name -%}
{%- when 'zap' -%}<svg class="icon" viewBox="0 0 24 24"><path d="M13 2 3 14h9l-1 8 10-12h-9l1-8z"/></svg>
{%- when 'shield' -%}<svg class="icon" viewBox="0 0 24 24"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/></svg>
{%- when 'headphones' -%}<svg class="icon" viewBox="0 0 24 24"><path d="M3 18v-6a9 9 0 0 1 18 0v6"/><path d="M21 19a2 2 0 0 1-2 2h-1v-6h3zM3 19a2 2 0 0 0 2 2h1v-6H3z"/></svg>
{%- when 'clock' -%}<svg class="icon" viewBox="0 0 24 24"><circle cx="12" cy="12" r="10"/><path d="M12 6v6l4 2"/></svg>
{%- when 'package' -%}<svg class="icon" viewBox="0 0 24 24"><path d="m7.5 4.27 9 5.15M21 8a2 2 0 0 0-1-1.73l-7-4a2 2 0 0 0-2 0l-7 4A2 2 0 0 0 3 8v8a2 2 0 0 0 1 1.73l7 4a2 2 0 0 0 2 0l7-4A2 2 0 0 0 21 16z"/><path d="m3.3 7 8.7 5 8.7-5M12 22V12"/></svg>
{%- when 'megaphone' -%}<svg class="icon" viewBox="0 0 24 24"><path d="m3 11 18-5v12L3 14v-3z"/><path d="M11.6 16.8a3 3 0 1 1-5.8-1.6"/></svg>
{%- when 'check' -%}<svg class="icon" viewBox="0 0 24 24"><path d="M20 6 9 17l-5-5"/></svg>
{%- when 'alert' -%}<svg class="icon" viewBox="0 0 24 24"><path d="m21.73 18-8-14a2 2 0 0 0-3.48 0l-8 14A2 2 0 0 0 4 21h16a2 2 0 0 0 1.73-3"/><path d="M12 9v4M12 17h.01"/></svg>
{%- endcase -%}
`,

  /* ============================== templates ============================== */
  "templates/index.liquid": f`{% section 'hero' %}
{% section 'announcement' %}
{% section 'features' %}
{% section 'product-grid' %}
`,
  "templates/category.liquid": f`<nav class="crumbs"><a href="/">{{ 'general.back_home' | t }}</a> / {{ category.name }}</nav>
<div class="pills">
  <a href="/" class="pill">{{ 'general.all' | t }}</a>
  {%- for c in categories -%}<a href="{{ c.url }}" class="pill{% if c.id == category.id %} active{% endif %}">{{ c.name }}</a>{%- endfor -%}
</div>
<h1 class="page-title">{{ category.name }} <small class="muted">{{ category.products_count }} 件商品</small></h1>
{% render 'product-grid', products: category.products, settings: settings %}
`,
  "templates/search.liquid": f`<h1 class="page-title">{{ 'general.search' | t }}</h1>
{% form 'search', class: 'search-bar' %}
  <input type="search" name="q" value="{{ search.terms }}" placeholder="{{ 'general.search_placeholder' | t }}" autofocus>
  <button class="btn">{{ 'general.search' | t }}</button>
{% endform %}
{%- if search.performed -%}
  <p class="muted">找到 {{ search.results_count }} 件与「{{ search.terms }}」相关的商品</p>
  {% render 'product-grid', products: search.results, settings: settings %}
{%- endif -%}
`,
  "templates/product.liquid": f`<nav class="crumbs">
  <a href="/">{{ 'general.back_home' | t }}</a>
  {%- if product.category %} / <a href="{{ product.category.url }}">{{ product.category.name }}</a>{% endif %}
</nav>

<div class="product-layout">
  <div class="product-gallery card">
    {%- if product.image != blank -%}
      {{ product.image | image_tag: alt: product.name }}
    {%- else -%}
      <div class="placeholder">{% render 'icon', name: 'package' %}</div>
    {%- endif -%}
  </div>

  <div class="product-info">
    <h1>{{ product.name }}</h1>
    {%- if product.summary != blank %}<p class="muted">{{ product.summary }}</p>{% endif %}
    <div class="product-meta">
      <span class="tag">{% if product.delivery_type == 'manual' %}人工发货{% else %}自动发货{% endif %}</span>
      {%- if product.unlimited -%}<span class="tag">{{ 'product.in_stock' | t }}</span>
      {%- elsif product.available -%}<span class="tag">{{ 'product.stock' | t: count: product.stock }}</span>
      {%- else -%}<span class="tag tag-dark">{{ 'product.sold_out' | t }}</span>{%- endif -%}
      {%- if product.sales > 0 %}<span class="tag">{{ 'product.sales' | t: count: product.sales }}</span>{% endif %}
    </div>

    {% form 'checkout', product, class: 'card buy-form' %}
      {%- if form.error != blank %}<div class="alert alert-error">{% render 'icon', name: 'alert' %}<span>{{ form.error }}</span></div>{% endif -%}

      {%- if product.options.size > 0 -%}
        {%- assign selected = form.values.option_id -%}
        {%- if selected == blank -%}
          {%- for o in product.options -%}{%- if o.available -%}{%- assign selected = o.id | append: '' -%}{%- break -%}{%- endif -%}{%- endfor -%}
        {%- endif -%}
        <div class="field">
          <span class="label">规格</span>
          <div class="choices">
            {%- for o in product.options -%}
            {%- assign oid = o.id | append: '' -%}
            <label class="choice{% unless o.available %} is-disabled{% endunless %}">
              <input type="radio" name="option_id" value="{{ o.id }}"{% if oid == selected %} checked{% endif %}{% unless o.available %} disabled{% endunless %}>
              <span>{{ o.name }}<small>{{ o.price | money }}{% unless o.available %} · 缺货{% endunless %}</small></span>
            </label>
            {%- endfor -%}
          </div>
        </div>
      {%- endif -%}

      {%- if product.addons.size > 0 -%}
        {%- assign picked = form.values.addon_ids | split: ',' -%}
        <div class="field">
          <span class="label">附加项</span>
          <div class="choices">
            {%- for a in product.addons -%}
            {%- assign aid = a.id | append: '' -%}
            <label class="choice{% unless a.available %} is-disabled{% endunless %}">
              <input type="checkbox" name="addon_ids" value="{{ a.id }}"{% if picked contains aid %} checked{% endif %}{% unless a.available %} disabled{% endunless %}>
              <span>{{ a.name }}<small>+{{ a.price | money }}</small></span>
            </label>
            {%- endfor -%}
          </div>
        </div>
      {%- endif -%}

      {%- if product.wholesale.size > 0 and product.options.size == 0 -%}
        <div class="wholesale">
          <span class="label">批发价</span>
          {%- for w in product.wholesale %}<span class="tag">满 {{ w.qty }} 件 {{ w.price | money }}/件</span>{% endfor -%}
        </div>
      {%- endif -%}

      {%- if product.buy_prompt != blank %}<div class="alert rte">{{ product.buy_prompt }}</div>{% endif -%}

      <div class="field-row">
        <label class="field">
          <span class="label">购买数量</span>
          <input type="number" name="quantity" min="{{ product.min_qty }}"{% if product.max_qty > 0 %} max="{{ product.max_qty }}"{% endif %} value="{{ form.values.quantity | default: product.min_qty }}" required>
        </label>
        <label class="field">
          <span class="label">{% if shop.contact_is_email %}邮箱{% else %}联系方式{% endif %}</span>
          <input type="{% if shop.contact_is_email %}email{% else %}text{% endif %}" name="contact" value="{{ form.values.contact }}" placeholder="{% if shop.contact_is_email %}用于接收卡密{% else %}QQ / 手机号 / 邮箱{% endif %}" required>
        </label>
      </div>

      {%- if product.input_label != blank -%}
      <label class="field">
        <span class="label">{{ product.input_label }}</span>
        <input type="text" name="buyer_input" value="{{ form.values.buyer_input }}" placeholder="请填写{{ product.input_label }}" required>
      </label>
      {%- endif -%}

      <div class="field-row">
        <label class="field">
          <span class="label">查询密码 <small class="muted">选填</small></span>
          <input type="password" name="query_password" autocomplete="new-password" placeholder="查询订单时需要">
        </label>
        <label class="field">
          <span class="label">优惠码 <small class="muted">选填</small></span>
          <input type="text" name="coupon" value="{{ form.values.coupon }}" placeholder="输入优惠码">
        </label>
      </div>

      {%- if shop.payment_channels.size > 0 -%}
      {%- assign channel = form.values.channel_id | default: shop.payment_channels.first.id | append: '' -%}
      <div class="field">
        <span class="label">支付方式</span>
        <div class="choices">
          {%- for ch in shop.payment_channels -%}
          {%- assign cid = ch.id | append: '' -%}
          <label class="choice">
            <input type="radio" name="channel_id" value="{{ ch.id }}"{% if cid == channel %} checked{% endif %}>
            <span>{{ ch.name }}</span>
          </label>
          {%- endfor -%}
        </div>
      </div>
      {%- else -%}
        <div class="alert">商城尚未配置支付方式</div>
      {%- endif -%}

      <div class="buy-bar">
        <div>
          <span class="muted small">合计</span>
          <strong class="price big" data-faka-total>{{ product.price | money }}</strong>
        </div>
        <button type="submit" class="btn btn-primary"{% unless product.available %} disabled{% endunless %}>
          {%- if product.available %}{{ 'product.buy_now' | t }}{% else %}{{ 'product.sold_out' | t }}{% endif -%}
        </button>
      </div>
    {% endform %}
  </div>
</div>

<section class="card rte product-description">
  <h2>商品介绍</h2>
  {%- if product.description != blank -%}{{ product.description }}{%- else -%}<p class="muted">暂无介绍</p>{%- endif -%}
</section>
`,
  "templates/order.liquid": f`<div class="narrow">
<div data-faka-order-poll data-order="{{ order.order_no }}" data-token="{{ order.token }}" data-status="{{ order.status }}" data-url="{{ order.url }}"></div>
{%- if order.authorized %}<div data-faka-remember data-order="{{ order.order_no }}" data-token="{{ order.token }}"></div>{% endif -%}

<section class="card">
  <div class="card-head">
    <h1>{{ 'order.title' | t }}</h1>
    <span class="status status-{{ order.status }}">{{ order.status_label }}</span>
  </div>
  <p class="mono muted">{{ order.order_no }}</p>
  <dl class="kv">
    <dt>商品</dt><dd><a href="{{ order.product_url }}">{{ order.product_name }}</a></dd>
    <dt>数量</dt><dd>{{ order.quantity }} × {{ order.unit_price | money }}</dd>
    {%- if order.discount > 0 %}<dt>优惠</dt><dd class="ok">-{{ order.discount | money }}</dd>{% endif %}
    <dt>实付</dt><dd class="price">{{ order.total | money }}</dd>
    <dt>联系方式</dt><dd>{{ order.contact }}</dd>
    {%- if order.buyer_input != blank %}<dt>附加信息</dt><dd>{{ order.buyer_input }}</dd>{% endif %}
    <dt>下单时间</dt><dd>{{ order.created_at | datetime }}</dd>
    {%- if order.paid_at %}<dt>支付时间</dt><dd>{{ order.paid_at | datetime }}</dd>{% endif %}
  </dl>
</section>

{%- if order.pending and order.authorized -%}
<section class="card">
  <h2>{% render 'icon', name: 'clock' %} 等待支付</h2>
  <p class="muted">请在 <b data-faka-countdown="{{ order.expires_at }}">--:--</b> 内完成支付，支付成功后页面会自动刷新</p>

  {%- if payment.type == 'crypto' -%}
    <div class="pay-box">
      <div class="qr">{{ payment.address | qr_svg }}</div>
      <div class="copy-row">
        <div><span class="muted small">转账金额（{{ payment.currency }} · {{ payment.network }}）</span><strong class="mono price big">{{ payment.amount }}</strong></div>
        <button type="button" class="btn btn-sm" data-faka-copy="{{ payment.amount }}">复制金额</button>
      </div>
      <div class="copy-row">
        <div><span class="muted small">收款地址</span><span class="mono break">{{ payment.address }}</span></div>
        <button type="button" class="btn btn-sm" data-faka-copy="{{ payment.address }}">复制地址</button>
      </div>
      <div class="alert alert-error">{% render 'icon', name: 'alert' %}<span>请转账<b>精确金额 {{ payment.amount }} {{ payment.currency }}</b>，系统按金额尾数自动识别订单，多转、少转或分多笔都无法自动到账。</span></div>
    </div>
  {%- elsif payment.type == 'qrcode' -%}
    <div class="pay-box">
      <div class="qr">{{ payment.content | qr_svg }}</div>
      <p class="muted center">请使用 {{ order.channel_name | default: '对应 App' }} 扫码支付 {{ order.total | money }}</p>
      {%- if payment.url != blank %}<a class="btn" href="{{ payment.url }}">在手机上打开支付</a>{% endif -%}
    </div>
  {%- else -%}
    {%- if payment_error != blank %}<div class="alert alert-error">{% render 'icon', name: 'alert' %}<span>{{ payment_error }}</span></div>{% endif -%}
    {% form 'pay', order %}
      {%- if payment_channels.size > 1 -%}
      <div class="choices">
        {%- for ch in payment_channels -%}
        <label class="choice">
          <input type="radio" name="channel_id" value="{{ ch.id }}"{% if ch.id == order.channel_id %} checked{% endif %}>
          <span>{{ ch.name }}</span>
        </label>
        {%- endfor -%}
      </div>
      {%- endif -%}
      <button class="btn btn-primary btn-block">立即支付 {{ order.total | money }}</button>
    {% endform %}
  {%- endif -%}
  <a class="btn btn-ghost btn-block" href="{{ order.url }}">我已支付，刷新状态</a>
</section>
{%- endif -%}

{%- if order.paid -%}
<div class="alert">{% render 'icon', name: 'clock' %}<span><b>支付成功，正在处理。</b>该订单需要人工处理或正在补货，完成后会通过邮件通知您，也可以稍后在订单查询页查看。</span></div>
{%- endif -%}

{%- if order.delivered and order.authorized -%}
<section class="card">
  <div class="card-head">
    <h2>{% render 'icon', name: 'check' %} 卡密信息</h2>
    <div class="actions">
      <button type="button" class="btn btn-sm" data-faka-copy-target="#delivery">复制全部</button>
      <button type="button" class="btn btn-sm" data-faka-download="#delivery" data-filename="{{ order.order_no }}.txt">下载</button>
    </div>
  </div>
  <p class="muted small">请妥善保存，建议立即复制到本地</p>
  <textarea id="delivery" hidden>{{ order.delivery }}</textarea>
  <ul class="cards">
    {%- for card in order.cards -%}
    <li><pre>{{ card }}</pre><button type="button" class="btn btn-sm" data-faka-copy="{{ card }}">复制</button></li>
    {%- endfor -%}
  </ul>
</section>
{%- endif -%}

{%- unless order.authorized -%}
<div class="alert">{% render 'icon', name: 'shield' %}<span>为保护订单安全，请通过 <a href="/query">订单查询</a> 验证联系方式后查看完整信息。</span></div>
{%- endunless -%}
</div>
`,
  "templates/query.liquid": f`<div class="narrow">
<h1 class="page-title">{{ 'order.query' | t }}</h1>
{% form 'query', class: 'card query-form' %}
  {%- if form.error != blank %}<div class="alert alert-error">{% render 'icon', name: 'alert' %}<span>{{ form.error }}</span></div>{% endif -%}
  <label class="field">
    <span class="label">订单号或联系方式</span>
    <input type="text" name="keyword" value="{{ form.values.keyword }}" required>
  </label>
  <label class="field">
    <span class="label">查询密码 <small class="muted">下单时设置了才需要填写</small></span>
    <input type="password" name="password" autocomplete="off">
  </label>
  <button class="btn btn-primary btn-block">查询</button>
{% endform %}

{%- if query.performed and query.error == blank -%}
  {%- if query.need_password > 0 %}<div class="alert">另有 {{ query.need_password }} 个订单设置了查询密码，请输入正确的密码后查看。</div>{% endif -%}
  {%- if query.orders.size > 0 -%}
  <div class="list">
    {%- for o in query.orders -%}
    <a class="card list-item" href="{{ o.url }}">
      <div><strong>{{ o.product_name }}</strong><p class="mono muted small">{{ o.order_no }} · {{ o.created_at | datetime }}</p></div>
      <div class="right"><span class="price">{{ o.total | money }}</span><span class="status status-{{ o.status }}">{{ o.status_label }}</span></div>
    </a>
    {%- endfor -%}
  </div>
  {%- elsif query.need_password == 0 -%}
  <div class="empty">没有找到订单</div>
  {%- endif -%}
{%- endif -%}

<section class="card">
  <h2>本机最近订单</h2>
  <ul class="recent" data-faka-recent-orders><li class="muted">暂无记录</li></ul>
</section>
</div>
`,
  "templates/404.liquid": f`<div class="empty big">
  <h1>404</h1>
  <p>页面不存在</p>
  <a class="btn btn-primary" href="/">{{ 'general.back_home' | t }}</a>
</div>
`,
  "templates/page.about.liquid": f`<div class="narrow card rte">
  <h1>关于我们</h1>
  <p>这是一个自定义页面示例：在主题的 <code>templates/</code> 目录下新建 <code>page.&lt;名称&gt;.liquid</code>，就可以通过 <code>/pages/&lt;名称&gt;</code> 访问。</p>
  <p>{{ shop.description }}</p>
</div>
`,

  /* ============================== assets ============================== */
  "assets/theme.css": f`*,*::before,*::after{box-sizing:border-box}
html{-webkit-text-size-adjust:100%}
body{margin:0;font-family:var(--font);font-size:15px;line-height:1.6;color:#18181b;background:var(--bg);min-height:100vh;display:flex;flex-direction:column}
.main{flex:1}
a{color:inherit;text-decoration:none}
a:hover{color:var(--accent)}
img{max-width:100%;display:block}
h1,h2,h3{line-height:1.3;margin:0 0 .5em}
p{margin:0 0 .75em}
code{background:#f1f5f9;padding:.1em .35em;border-radius:4px;font-size:.9em}
.container{width:100%;max-width:1200px;margin:0 auto;padding:0 20px}
.main{padding-top:24px;padding-bottom:48px;min-height:60vh}
.narrow{max-width:680px;margin:0 auto}
.muted{color:#71717a}
.small{font-size:13px}
.center{text-align:center}
.mono{font-family:ui-monospace,SFMono-Regular,Menlo,Consolas,monospace}
.break{word-break:break-all}
.ok{color:#16a34a}
.icon{width:1.15em;height:1.15em;fill:none;stroke:currentColor;stroke-width:2;stroke-linecap:round;stroke-linejoin:round;vertical-align:-.2em;flex-shrink:0}

/* header / footer */
.site-header{background:#fff;border-bottom:1px solid #e4e4e7;position:sticky;top:0;z-index:10}
.header-inner{display:flex;align-items:center;gap:20px;height:60px}
.brand{display:flex;align-items:center;gap:10px;font-weight:700;font-size:17px;white-space:nowrap}
.brand img{height:30px;width:auto;border-radius:6px}
.header-search{flex:1;max-width:360px;margin-left:auto}
.header-search input[type=search]{width:100%;height:36px;border:1px solid #e4e4e7;border-radius:999px;padding:0 16px;background:#f4f4f5;font:inherit}
.nav{display:flex;gap:18px;font-size:14px;color:#52525b}
.nav a.active{color:var(--accent);font-weight:600}
.site-footer{border-top:1px solid #e4e4e7;background:#fff;padding:28px 0;font-size:14px;text-align:center}
@media (max-width:720px){
  .header-inner{flex-wrap:wrap;height:auto;padding:10px 0;gap:8px 16px}
  .header-search{order:3;max-width:none;flex-basis:100%}
  .nav{margin-left:auto;gap:12px}
}

/* blocks */
.card{background:#fff;border:1px solid #e4e4e7;border-radius:var(--radius);padding:20px;margin-bottom:16px}
.card-head{display:flex;align-items:center;justify-content:space-between;gap:12px}
.card-head h1,.card-head h2{margin:0}
.block{margin-bottom:28px}
.block-title,.page-title{font-size:22px;margin:4px 0 16px}
.page-title small{font-size:14px;font-weight:400}
.crumbs{font-size:13px;color:#71717a;margin-bottom:16px}
.hero{border-radius:var(--radius);padding:56px 40px;margin-bottom:20px;color:#fff;background:linear-gradient(135deg,var(--accent),color-mix(in srgb,var(--accent) 55%,#000));background-size:cover;background-position:center}
.hero h1{font-size:34px;margin-bottom:8px}
.hero p{opacity:.9;font-size:16px;max-width:640px}
.hero-center{text-align:center}
.hero-center p{margin-left:auto;margin-right:auto}
@media (max-width:720px){.hero{padding:36px 22px}.hero h1{font-size:26px}}
.notice{display:flex;gap:12px;align-items:flex-start;background:#fff;border:1px solid #e4e4e7;border-left:4px solid var(--accent);border-radius:var(--radius);padding:14px 18px;margin-bottom:20px}
.notice .icon{color:var(--accent);margin-top:3px}
.features{display:grid;grid-template-columns:repeat(auto-fit,minmax(200px,1fr));gap:12px;margin-bottom:28px}
.feature{display:flex;gap:12px;align-items:center;background:#fff;border:1px solid #e4e4e7;border-radius:var(--radius);padding:16px}
.feature p{margin:0;font-size:13px;color:#71717a}
.feature-icon{display:grid;place-items:center;width:40px;height:40px;border-radius:10px;background:color-mix(in srgb,var(--accent) 12%,#fff);color:var(--accent);font-size:20px}
.pills{display:flex;gap:8px;flex-wrap:wrap;margin-bottom:16px}
.pill{padding:6px 14px;border-radius:999px;background:#fff;border:1px solid #e4e4e7;font-size:14px}
.pill.active{background:var(--accent);border-color:var(--accent);color:#fff}

/* product grid */
.grid{display:grid;grid-template-columns:repeat(var(--cols),minmax(0,1fr));gap:16px}
@media (max-width:1024px){.grid{grid-template-columns:repeat(3,minmax(0,1fr))}}
@media (max-width:720px){.grid{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}}
.product-card{padding:0;overflow:hidden;display:flex;flex-direction:column;margin:0;transition:transform .15s,box-shadow .15s}
.product-card:hover{transform:translateY(-2px);box-shadow:0 8px 24px rgba(0,0,0,.08);color:inherit}
.product-card.is-soldout{opacity:.6}
.product-media{position:relative;aspect-ratio:var(--ratio);background:#f4f4f5}
.product-media img{width:100%;height:100%;object-fit:cover}
.placeholder{width:100%;height:100%;display:grid;place-items:center;color:#a1a1aa;font-size:40px}
.badge{position:absolute;top:10px;left:10px;font-size:12px;padding:2px 8px;border-radius:999px;color:#fff}
.badge-dark{background:rgba(0,0,0,.7)}
.badge-accent{background:var(--price)}
.product-body{padding:12px 14px 14px;display:flex;flex-direction:column;gap:4px;flex:1}
.product-body h3{font-size:15px;margin:0;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden}
.clamp{font-size:13px;margin:0;display:-webkit-box;-webkit-line-clamp:1;-webkit-box-orient:vertical;overflow:hidden}
.product-foot{margin-top:auto;display:flex;align-items:baseline;justify-content:space-between;gap:8px;flex-wrap:wrap}
.price{color:var(--price);font-weight:700}
.price small{font-weight:400;font-size:12px}
.price s{color:#a1a1aa;font-weight:400;font-size:12px}
.price.big{font-size:24px;display:block}

/* product page */
.product-layout{display:grid;grid-template-columns:minmax(0,5fr) minmax(0,7fr);gap:24px;align-items:start}
@media (max-width:900px){.product-layout{grid-template-columns:1fr}}
.product-gallery{padding:0;overflow:hidden;aspect-ratio:1/1}
.product-gallery img{width:100%;height:100%;object-fit:cover}
.product-info h1{font-size:24px}
.product-meta{display:flex;flex-wrap:wrap;gap:6px;margin-bottom:16px}
.tag{display:inline-block;font-size:12px;padding:2px 10px;border-radius:999px;background:#f4f4f5;color:#52525b;margin-right:4px}
.tag-dark{background:#18181b;color:#fff}
.buy-form{display:grid;gap:16px}
.field{display:grid;gap:6px}
.field-row{display:grid;grid-template-columns:1fr 1fr;gap:12px}
@media (max-width:560px){.field-row{grid-template-columns:1fr}}
.label{font-size:13px;font-weight:600;color:#3f3f46}
input[type=text],input[type=email],input[type=number],input[type=password],input[type=search]{width:100%;height:40px;border:1px solid #d4d4d8;border-radius:calc(var(--radius) * .6);padding:0 12px;font:inherit;background:#fff}
input:focus{outline:2px solid color-mix(in srgb,var(--accent) 40%,transparent);border-color:var(--accent)}
.choices{display:flex;flex-wrap:wrap;gap:8px}
.choice{position:relative;cursor:pointer}
.choice input{position:absolute;opacity:0;pointer-events:none}
.choice span{display:flex;flex-direction:column;padding:8px 14px;border:1px solid #d4d4d8;border-radius:calc(var(--radius) * .6);font-size:14px;line-height:1.35;background:#fff}
.choice small{color:#71717a;font-size:12px}
.choice input:checked+span{border-color:var(--accent);box-shadow:0 0 0 1px var(--accent);background:color-mix(in srgb,var(--accent) 6%,#fff)}
.choice input:focus-visible+span{outline:2px solid var(--accent)}
.choice.is-disabled{opacity:.45;cursor:not-allowed}
.wholesale{display:flex;flex-wrap:wrap;gap:6px;align-items:center}
.buy-bar{display:flex;align-items:center;justify-content:space-between;gap:16px;border-top:1px dashed #e4e4e7;padding-top:16px}
.product-description{margin-top:8px}
.cf-turnstile{min-height:65px}

/* buttons / alerts */
.btn{display:inline-flex;align-items:center;justify-content:center;gap:6px;height:40px;padding:0 18px;border-radius:calc(var(--radius) * .6);border:1px solid #d4d4d8;background:#fff;font:inherit;font-weight:600;cursor:pointer;color:#18181b}
.btn:hover{border-color:var(--accent);color:var(--accent)}
.btn:disabled{opacity:.5;cursor:not-allowed}
.btn-primary{background:var(--accent);border-color:var(--accent);color:#fff;min-width:140px;height:44px}
.btn-primary:hover{color:#fff;filter:brightness(1.08)}
.btn-light{background:#fff;color:#18181b;border-color:#fff;margin-top:8px}
.btn-ghost{border-color:transparent;background:transparent;color:#71717a;font-weight:500}
.btn-sm{height:30px;padding:0 10px;font-size:13px}
.btn-block{width:100%;margin-top:10px}
.alert{display:flex;gap:10px;align-items:flex-start;padding:12px 14px;border-radius:calc(var(--radius) * .6);background:#f4f4f5;font-size:14px;margin-bottom:16px}
.alert .icon{margin-top:3px}
.alert-error{background:#fef2f2;color:#b91c1c}
.buy-form .alert{margin:0}
.empty{text-align:center;padding:60px 20px;color:#71717a}
.empty.big h1{font-size:64px;color:#d4d4d8;margin:0}

/* order */
.kv{display:grid;grid-template-columns:auto 1fr;gap:8px 24px;margin:12px 0 0;font-size:14px}
.kv dt{color:#71717a}
.kv dd{margin:0;word-break:break-all}
.status{font-size:12px;padding:3px 10px;border-radius:999px;background:#f4f4f5;white-space:nowrap}
.status-delivered{background:#dcfce7;color:#15803d}
.status-pending{background:#fef9c3;color:#a16207}
.status-paid{background:#dbeafe;color:#1d4ed8}
.status-failed{background:#fee2e2;color:#b91c1c}
.pay-box{display:grid;gap:12px;justify-items:center;margin-top:12px}
.qr{background:#fff;padding:12px;border:1px solid #e4e4e7;border-radius:12px;width:232px}
.qr svg{width:100%;height:auto;display:block}
.copy-row{display:flex;justify-content:space-between;align-items:center;gap:12px;width:100%;padding:12px;border:1px solid #e4e4e7;border-radius:calc(var(--radius) * .6);background:#fafafa}
.copy-row>div{display:grid;min-width:0}
.cards{list-style:none;padding:0;margin:0;display:grid;gap:8px}
.cards li{display:flex;gap:10px;align-items:flex-start;justify-content:space-between;padding:10px 12px;border:1px solid #e4e4e7;border-radius:8px;background:#fafafa}
.cards pre{margin:0;white-space:pre-wrap;word-break:break-all;font-size:13px;font-family:ui-monospace,Menlo,monospace}
.actions{display:flex;gap:6px}
.list{display:grid;gap:10px;margin-bottom:16px}
.list-item{display:flex;justify-content:space-between;gap:12px;margin:0;align-items:center}
.list-item p{margin:0}
.list-item .right{display:grid;justify-items:end;gap:4px}
.recent{margin:0;padding-left:18px;font-size:14px}
.recent span{color:#71717a;font-size:12px;margin-left:6px}
.search-bar{display:flex;gap:8px;margin-bottom:16px}

/* rich text */
.rte img{border-radius:8px;margin:8px 0}
.rte>:last-child{margin-bottom:0}
`,
};
