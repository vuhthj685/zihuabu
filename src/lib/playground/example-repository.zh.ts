// The Chinese edition of the same fixture. Paths stay fixed so all nested addresses match.
export const CHINESE_SHOP: Record<string, string> = {
  "README.md": "# 网上商店\n\n顾客通过网页商店和移动端下单，支付服务负责收款，账簿记录每笔交易。\n\n双击方框可进入下一层，点击连线可查看两个服务之间传递的内容。",
  ".subcanvas": "title: 网上商店\ndescription: 顾客通过网页商店和移动端下单，支付服务收款，账簿记录每笔交易。双击方框进入下一层。",
  "web/.subcanvas": `title: 网页商店
color: green
connects:
  - to: payments
    label: 请求扣款
    description: |
      下单后，付款按钮会请求支付服务扣款。

      卡号由支付服务商的表单处理，网页商店只接收支付凭证。
`,
  "web/README.md": "顾客可以在这里浏览商品、结算和授权访问。",
  "web/storefront/README.md": "商品展示和搜索。网页有缓存，服务响应较慢时仍能浏览。",
  "web/storefront/.subcanvas": "title: 商品展示\nconnects:\n  - to: web/checkout\n    label: 加入购物车",
  "web/checkout/README.md": "依次确认购物车、填写收货地址和付款。各步骤单独显示，刷新后仍可继续。",
  "web/checkout/.subcanvas": "title: 结算\ncolor: green\nconnects:\n  - to: web/sign-in\n    label: 需要授权\n    description: 访客可将商品加入购物车，付款前需要验证身份，验证后返回结算页。",
  "web/checkout/cart/README.md": "下单前保留购物车。付款时再次核价，以当前商品价格结算。",
  "web/checkout/cart/.subcanvas": "title: 购物车\nconnects:\n  - to: web/checkout/shipping-address\n    label: 下一步",
  "web/checkout/shipping-address/README.md": "在生成订单前检查收货地址，只有通过验证的订单才进入付款流程。",
  "web/checkout/shipping-address/.subcanvas": "title: 收货地址\nconnects:\n  - to: web/checkout/pay-button\n    label: 确认后付款",
  "web/checkout/pay-button/README.md": "扣款处理中禁用付款按钮，避免顾客重复提交。",
  "web/checkout/pay-button/.subcanvas": "title: 付款按钮\ncolor: blue",
  "web/sign-in/README.md": "授权状态保留三十天，网页与服务接口统一校验。",
  "web/sign-in/.subcanvas": "title: 访客授权",
  "api/README.md": "为移动端和合作方提供订单服务，与网页商店采用相同的订单规则。",
  "api/.subcanvas": "title: 服务接口\ncolor: blue\nconnects:\n  - to: payments\n    label: 请求扣款\n    description: 以订单编号标识同一笔扣款，重复请求会返回先前结果。",
  "api/routes/README.md": "请求进入后先验证身份，再检查操作权限。",
  "api/routes/.subcanvas": "title: 请求路由\ncolor: purple\nconnects:\n  - to: api/orders",
  "api/orders/README.md": "从购物车创建订单，依次跟踪已付款、已发货和已送达。",
  "api/orders/.subcanvas": "title: 订单\nconnects:\n  - to: api/database\n    label: 读写订单",
  "api/database/README.md": "保存订单、顾客和地址。资金交易由账簿单独记录。",
  "api/database/.subcanvas": "title: 业务数据库\ncolor: blue\nshape: cylinder",
  "payments/README.md": "通过支付服务商扣款，并保存扣款记录。\n\n## 扣款规则\n\n- 每份订单只扣款一次。\n- 结算后同步写入账簿。\n- 扣款失败时由顾客重新发起。",
  "payments/.subcanvas": "title: 支付服务\nconnects:\n  - to: ledger\n    label: 记账分录\n    description: 为每笔已结算的扣款写入分录，重复请求只保留一笔账。",
  "ledger/README.md": "采用复式记账，每笔资金变动记录一组金额互相抵消的分录。",
  "ledger/.subcanvas": "title: 账簿\ncolor: orange",
  "ledger/journal/README.md": "分录只追加。出现错误时以一笔反向分录冲正。",
  "ledger/journal/.subcanvas": "title: 交易分录",
  "ledger/reconcile/README.md": "每晚将支付机构的打款记录和账簿核对，有差异就标记出来。",
  "ledger/reconcile/.subcanvas": "title: 对账\ncolor: orange\nconnects:\n  - to: ledger/journal\n    label: 读取分录\n  - to: ledger/reports",
  "ledger/reports/README.md": "从交易分录直接汇总每月收入、退款和手续费。",
  "ledger/reports/.subcanvas": "title: 月度报表",
}
