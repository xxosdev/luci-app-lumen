'use strict';
'require view';
'require dom';
'require poll';
'require uci';
'require form';
'require ui';
'require lumen.api as api';


function getFormFieldElement(sectionId, optName) {
	var el = document.getElementById('widget.cbid.lumen.' + sectionId + '.' + optName);
	if (!el)
		el = document.getElementById('cbid.lumen.' + sectionId + '.' + optName);
	if (!el)
		el = document.querySelector('[name="cbid.lumen.' + sectionId + '.' + optName + '"]');
	return el;
}

function readFormField(sectionId, optName, defVal) {
	var el = getFormFieldElement(sectionId, optName);
	var v;
	if (el)
		v = el.value;
	else {
		v = uci.get('lumen', sectionId, optName);
		if (Array.isArray(v)) v = v[0];
	}
	if (v == null || String(v).trim() === '')
		return defVal || '';
	return String(v).trim();
}

function renderIpProbeWidget(sectionId, family) {
	var pfx = (family === 6) ? 'ipv6' : 'ipv4';
	var famLabel = (family === 6) ? 'IPv6' : 'IPv4';

	var body = E('div', { 'style': 'min-height:24px;' }, [
		E('span', { 'class': 'spinning' }, _('正在检测地址...'))
	]);
	var sourceHint = E('span', { 'style': 'font-size:11px;color:var(--text-color-medium,#6b7280);' }, '');
	var refreshBtn = E('button', {
		'type': 'button',
		'class': 'btn cbi-button cbi-button-neutral',
		'style': 'padding:1px 8px;font-size:12px;margin:0;',
		'click': function(ev) {
			ev.preventDefault();
			runProbe(true);
		}
	}, _('刷新地址'));

	var host = E('div', {
		'style': 'padding:8px 10px;border:1px solid var(--border-color-low,#e5e7eb);border-radius:6px;background:var(--background-color-low,#f3f4f6);font-size:12px;line-height:1.6;'
	}, [
		E('div', { 'style': 'display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:6px;flex-wrap:wrap;' }, [
			E('div', { 'style': 'display:flex;align-items:center;gap:6px;flex-wrap:wrap;' }, [
				E('strong', { 'style': 'font-size:12px;' }, _('地址检测')),
				sourceHint
			]),
			refreshBtn
		]),
		body
	]);

	var reqSeq = 0;
	var timer = null;
	var pollTimer = null;
	var probing = false;
	var lastSig = null;

	function cleanup() {
		document.removeEventListener('input', onFieldEvent, true);
		document.removeEventListener('change', onFieldEvent, true);
		document.removeEventListener('keyup', onFieldEvent, true);
		document.removeEventListener('focusout', onFieldEvent, true);
		if (pollTimer) {
			window.clearInterval(pollTimer);
			pollTimer = null;
		}
		if (timer) {
			window.clearTimeout(timer);
			timer = null;
		}
	}

	function isFieldTarget(t, optName) {
		if (!t) return false;
		var sid = sectionId;
		if (t.id === 'widget.cbid.lumen.' + sid + '.' + optName)
			return true;
		if (t.id === 'cbid.lumen.' + sid + '.' + optName)
			return true;
		if (t.name === 'cbid.lumen.' + sid + '.' + optName)
			return true;
		return false;
	}

	function readCurrentState() {
		var source = readFormField(sectionId, pfx + '_source', 'iface');
		if (source !== 'iface' && source !== 'url' && source !== 'cmd')
			source = 'iface';
		var value;
		if (source === 'iface')
			value = readFormField(sectionId, pfx + '_iface', family === 6 ? 'auto' : 'wan');
		else if (source === 'url')
			value = readFormField(sectionId, pfx + '_url', '');
		else
			value = readFormField(sectionId, pfx + '_cmd', '');
		var match = readFormField(sectionId, pfx + '_match', '');
		return { source: source, value: value, match: match };
	}

	function stateSignature(st) {
		return st.source + '\u0001' + st.value + '\u0001' + st.match;
	}

	function sourceLabel(st) {
		if (st.source === 'iface')
			return _('来源：网卡接口 ') + (st.value || 'auto');
		if (st.source === 'url')
			return _('来源：探测 URL ') + (st.value || _('默认'));
		return _('来源：自定义命令');
	}

	function runProbe(force) {
		if (!document.body.contains(host)) {
			cleanup();
			return;
		}
		var st = readCurrentState();
		var sig = stateSignature(st);
		if (!force && sig === lastSig)
			return;
		lastSig = sig;
		sourceHint.textContent = sourceLabel(st);
		var seq = ++reqSeq;
		probing = true;
		refreshBtn.disabled = true;
		refreshBtn.textContent = _('检测中...');
		body.textContent = '';
		body.appendChild(E('span', { 'class': 'spinning' }, _('正在检测地址...')));

		api.probeIp(family, st.source, st.value, st.match).then(function(res) {
			if (seq !== reqSeq || !document.body.contains(host))
				return;
			probing = false;
			refreshBtn.disabled = false;
			refreshBtn.textContent = _('刷新地址');
			body.textContent = '';
			var cands = (res && Array.isArray(res.candidates)) ? res.candidates : [];
			var selected = (res && res.selected) ? res.selected : '';

			if (cands.length) {
				body.appendChild(E('div', { 'style': 'font-size:11px;color:var(--text-color-medium,#6b7280);margin-bottom:3px;' },
					_('候选地址（共 ') + cands.length + _(' 个，点击设为 @序号）')));
				var chips = cands.map(function(ip, idx) {
					var isSel = selected && selected === ip;
					return E('button', {
						'type': 'button',
						'class': 'btn cbi-button cbi-button-neutral',
						'style': 'display:inline-flex;align-items:center;gap:4px;padding:1px 6px;font-size:12px;font-family:monospace;margin:0;' +
							(isSel ? 'border-color:var(--primary-color-high,#1976d2);color:var(--primary-color-high,#1976d2);background:var(--background-color-high,#fff);' : ''),
						'title': _('点击将匹配规则设为 @') + (idx + 1),
						'click': function(ev) {
							ev.preventDefault();
							var inp = getFormFieldElement(sectionId, pfx + '_match');
							if (inp) {
								inp.value = '@' + (idx + 1);
								inp.dispatchEvent(new Event('change', { bubbles: true }));
								inp.dispatchEvent(new Event('keyup', { bubbles: true }));
								schedule();
							}
						}
					}, [
						E('span', { 'style': 'opacity:0.75;' }, '@' + (idx + 1)),
						E('span', { 'style': 'word-break:break-all;' }, ip),
						isSel ? E('span', { 'style': 'font-size:10px;' }, '✓') : null
					]);
				});
				body.appendChild(E('div', { 'style': 'display:flex;flex-wrap:wrap;gap:4px;margin-bottom:6px;' }, chips));
			}

			if (res && res.ok && selected) {
				body.appendChild(E('div', { 'style': 'font-size:11px;color:var(--text-color-medium,#6b7280);margin-bottom:3px;' },
					_('使用地址（写入 DNS 的最终 ') + famLabel + _(' 地址）')));
				body.appendChild(E('div', {
					'style': 'display:flex;align-items:center;gap:8px;padding:5px 8px;border:1px solid var(--border-color-medium,#d1d5db);border-radius:5px;background:var(--background-color-high,#fff);'
				}, [
					E('var', { 'style': 'flex:1;font-family:monospace;font-size:13px;font-weight:600;word-break:break-all;' }, selected),
					E('button', {
						'type': 'button',
						'class': 'btn cbi-button cbi-button-neutral',
						'style': 'padding:1px 8px;font-size:12px;margin:0;flex-shrink:0;',
						'click': function(ev) {
							ev.preventDefault();
							api.copyTextWithToast(selected, famLabel);
						}
					}, _('复制'))
				]));
			} else {
				body.appendChild(E('div', { 'style': 'color:var(--error-color-high,#f62b12);word-break:break-all;' },
					_('无法获取地址：') + ((res && res.error) || _('未知错误'))));
			}
		}).catch(function(err) {
			if (seq !== reqSeq || !document.body.contains(host))
				return;
			probing = false;
			refreshBtn.disabled = false;
			refreshBtn.textContent = _('刷新地址');
			body.textContent = '';
			body.appendChild(E('div', { 'style': 'color:var(--error-color-high,#f62b12);' },
				_('检测失败：') + (err.message || err)));
		});
	}

	function schedule() {
		if (timer)
			window.clearTimeout(timer);
		timer = window.setTimeout(function() { runProbe(false); }, 350);
	}

	function tick() {
		if (!document.body.contains(host)) {
			cleanup();
			return;
		}
		if (probing)
			return;
		var st = readCurrentState();
		if (stateSignature(st) !== lastSig)
			runProbe(false);
	}

	function onFieldEvent(ev) {
		if (!document.body.contains(host)) {
			cleanup();
			return;
		}
		var t = ev && ev.target;
		if (!t)
			return;
		if (isFieldTarget(t, pfx + '_source') || isFieldTarget(t, pfx + '_iface') ||
		    isFieldTarget(t, pfx + '_url') || isFieldTarget(t, pfx + '_cmd') ||
		    isFieldTarget(t, pfx + '_match'))
			schedule();
	}

	document.addEventListener('input', onFieldEvent, true);
	document.addEventListener('change', onFieldEvent, true);
	document.addEventListener('keyup', onFieldEvent, true);
	document.addEventListener('focusout', onFieldEvent, true);
	pollTimer = window.setInterval(tick, 600);
	window.setTimeout(function() { runProbe(true); }, 120);
	return host;
}

return view.extend({
	load: function() {
		return Promise.all([
			uci.load('lumen'),
			api.status().catch(function() { return {}; })
		]).then(function(res) {
			return res[1];
		});
	},

	render: function(latestSt) {
		latestSt = latestSt || {};
		var m, topHost;
		var pollBusy = false;
		var lastSig = api.statusSignature(latestSt);

		var refreshLiveState = function(force) {
			return api.status().then(function(st) {
				if (!st) return;
				var sig = api.statusSignature(st);
				latestSt = st;
				if (!force && sig === lastSig)
					return;
				lastSig = sig;
				if (topHost)
					dom.content(topHost, makeTopBar(st));
				if (m && !document.querySelector('body.modal-overlay-active')) {
					var cells = document.querySelectorAll('td[data-name="_ddns_live"]');
					cells.forEach(function(td) {
						var tr = td.closest('tr[data-sid]');
						if (tr)
							dom.content(td, renderDdnsLiveCell(tr.getAttribute('data-sid')));
					});
				}
			}).catch(function() {});
		};

		var syncActive = false;
		var syncTimer = null;

		var stopSyncPoll = function() {
			if (syncTimer) {
				window.clearTimeout(syncTimer);
				syncTimer = null;
			}
		};

		var notifySyncErrors = function(r) {
			var msg = (r && r.error) || _('请检查服务商密钥或域名配置');
			var errs = (r && Array.isArray(r.errors)) ? r.errors : [];
			var box = E('div', {});
			box.appendChild(E('p', {}, _('同步失败：') + msg));
			if (errs.length) {
				var ul = E('ul', { 'style': 'margin:6px 0 0 18px;padding:0;' });
				errs.slice(0, 20).forEach(function(it) {
					var label = '';
					if (it.id) label += it.id + ' ';
					if (it.domains) label += '(' + it.domains + ') ';
					label += (it.message || _('未知错误'));
					ul.appendChild(E('li', {}, label));
				});
				box.appendChild(ul);
			}
			ui.addNotification(null, box, 'danger');
		};

		var runSync = function(sectionId, titleText) {
			if (syncActive)
				return Promise.resolve();
			syncActive = true;
			var modalText = E('p', { 'class': 'spinning' }, _('正在提交更改并向 DNS 服务商同步解析记录...'));
			ui.showModal(titleText, [ modalText ], 'cbi-modal');
			var finish = function() {
				stopSyncPoll();
				syncActive = false;
			};
			return m.save(null, true).catch(function() {}).then(function() {
				return api.applyIfDirty();
			}).then(function() {
				return api.ddnsSyncStart(sectionId || '', true);
			}).then(function(r) {
				if (!r || !r.ok) {
					finish();
					ui.hideModal();
					if (r && r.already_running)
						ui.addNotification(null, E('p', _('同步任务已在后台运行，请稍候再试。')), 'warning');
					else
						notifySyncErrors(r);
					return refreshLiveState(true);
				}
				var polls = 0;
				var pollOnce = function() {
					api.ddnsJobStatus().then(function(st) {
						if (!st)
							throw new Error('empty ddns job status');
						if (st.running === true && st.done !== true) {
							polls++;
							if (polls > 300)
								throw new Error(_('同步超时，请稍后在日志中查看进度'));
							if (st.stage)
								dom.content(modalText, st.stage);
							syncTimer = window.setTimeout(pollOnce, 1000);
							return;
						}
						finish();
						ui.hideModal();
						if (st.ok) {
							ui.addTimeLimitedNotification(null,
								E('p', _('同步完成：更新 ') + (st.updated || 0) + _(' 条，未变化跳过 ') + (st.skipped || 0) + _(' 条。')),
								3000, 'info');
						} else {
							notifySyncErrors(st);
						}
						return refreshLiveState(true);
					}).catch(function(err) {
						finish();
						ui.hideModal();
						ui.addNotification(null, E('p', _('请求异常：') + (err && err.message ? err.message : err)), 'danger');
						return refreshLiveState(true);
					});
				};
				pollOnce();
				return null;
			}).catch(function(err) {
				finish();
				ui.hideModal();
				ui.addNotification(null, E('p', _('请求异常：') + (err && err.message ? err.message : err)), 'danger');
			});
		};

		var makeTopBar = function(st) {
			return api.renderStatusBar(st, [
				E('button', {
					'type': 'button',
					'class': 'btn cbi-button cbi-button-action',
					'click': function() { runSync('', _('同步全部动态域名')); }
				}, _('立即同步全部'))
			]);
		};

		var renderDdnsLiveCell = function(section_id) {
			var st = (latestSt.ddns && latestSt.ddns[section_id]) || null;
			var badges = [];
			if (!st) {
				badges.push(api.makeBadge('muted', _('未同步')));
			} else if (!st.ok) {
				badges.push(api.makeBadge('bad', st.message || _('失败')));
			} else {
				if (st.ipv6)
					badges.push(api.makeBadge('ok', 'AAAA ' + st.ipv6, { 'title': _('最终 IPv6：') + st.ipv6 }));
				if (st.ipv4)
					badges.push(api.makeBadge('info', 'A ' + st.ipv4, { 'title': _('最终 IPv4：') + st.ipv4 }));
				if (!st.ipv6 && !st.ipv4)
					badges.push(api.makeBadge('ok', _('已同步')));
			}
			var badgeBox = E('div', { 'style': 'display:flex;align-items:center;flex-wrap:wrap;gap:4px;' }, badges);
			var btn = E('button', {
				'type': 'button',
				'class': 'btn cbi-button cbi-button-neutral',
				'style': 'padding:1px 8px;font-size:12px;',
				'click': function(ev) {
					ev.preventDefault();
					runSync(section_id, _('同步域名 — ') + (uci.get('lumen', section_id, 'name') || section_id));
				}
			}, _('同步'));
			return E('div', { 'style': 'display:flex;align-items:center;flex-wrap:wrap;gap:6px;' }, [ badgeBox, btn ]);
		};

		topHost = E('div', {}, [ makeTopBar(latestSt) ]);
		var onVisChange = function() {
			if (!document.body.contains(topHost)) {
				document.removeEventListener('visibilitychange', onVisChange);
				return;
			}
			if (!document.hidden && !pollBusy) {
				pollBusy = true;
				refreshLiveState(false).finally(function() { pollBusy = false; });
			}
		};
		document.addEventListener('visibilitychange', onVisChange);
		poll.add(function() {
			if (!document.body.contains(topHost)) {
				document.removeEventListener('visibilitychange', onVisChange);
				return false;
			}
			if (document.hidden || pollBusy) return;
			pollBusy = true;
			return refreshLiveState(false).finally(function() { pollBusy = false; });
		}, 10);

		m = new form.Map('lumen', _('动态域名'),
			_('自动检测公网 IPv6 (AAAA) 与 IPv4 (A) 地址变更并实时更新至云解析服务商。'));

		var s = m.section(form.GridSection, 'ddns', _('解析规则'));
		s.addremove = true;
		s.anonymous = true;
		s.sortable = true;
		s.cloneable = true;
		s.filterrow = true;
		s.nodescriptions = true;
		s.addbtntitle = _('添加规则');
		s.modaltitle = function(section_id) {
			var nm = uci.get('lumen', section_id, 'name');
			return _('动态域名规则') + (nm ? (' — ' + nm) : '');
		};

		s.tab('basic', _('基本设置'));
		s.tab('ipv6', _('IPv6 设置'));
		s.tab('ipv4', _('IPv4 设置'));

		var o;

		o = s.taboption('basic', form.Flag, 'enabled', _('启用'));
		o.default = '1';
		o.editable = true;

		o = s.taboption('basic', form.Value, 'name', _('名称'));
		o.placeholder = 'Home-IPv6';
		o.rmempty = false;

		o = s.taboption('basic', form.ListValue, 'provider', _('DNS 服务商'));
		api.DNS_PROVIDERS.forEach(function(p) { o.value(p[0], p[1]); });
		o.default = 'cloudflare';
		o.rmempty = false;
		o.textvalue = function(section_id) {
			return api.providerLabel(uci.get('lumen', section_id, 'provider') || 'cloudflare');
		};

		o = s.taboption('basic', form.DynamicList, 'domain', _('域名'),
			_('支持多个子域名或泛域名（如 nas.example.com、*.example.com）。'));
		o.placeholder = 'nas.example.com';
		o.rmempty = false;
		o.textvalue = function(section_id) {
			var list = api.toArrayClean(uci.get('lumen', section_id, 'domain'));
			return list.length ? E('var', {}, list.join(', ')) : E('em', _('未设置'));
		};

		o = s.option(form.DummyValue, '_stack_col', _('记录类型'));
		o.modalonly = false;
		o.textvalue = function(section_id) {
			var v6 = uci.get('lumen', section_id, 'ipv6_enable') !== '0';
			var v4 = uci.get('lumen', section_id, 'ipv4_enable') === '1';
			var out = [];
			if (v6) out.push(api.makeBadge('ok', 'AAAA'));
			if (v4) out.push(api.makeBadge('info', 'A'));
			if (!out.length) out.push(api.makeBadge('warn', _('未选')));
			return E('div', { 'style': 'display:flex;gap:4px;flex-wrap:wrap;' }, out);
		};

		o = s.taboption('basic', form.Value, 'api_id', _('API ID / 账户'),
			_('阿里云填 AccessKey ID；腾讯云填 SecretId；DNSPod 国内版填 ID；Cloudflare 使用 API Token 时留空。'));
		o.optional = true;
		o.modalonly = true;

		o = s.taboption('basic', form.Value, 'api_secret', _('API Token / 密钥'));
		o.password = true;
		o.optional = true;
		o.modalonly = true;

		o = s.taboption('basic', form.Value, 'ext_param', _('扩展参数 / Callback URL'),
			_('可选：Cloudflare 填 Zone ID；Vercel 填 teamId；EdgeOne 国际站填 intl；Callback 模式填回调 URL。'));
		o.optional = true;
		o.modalonly = true;

		o = s.taboption('basic', form.DummyValue, '_cb_tpl', _('Callback 模板'));
		o.modalonly = true;
		o.depends('provider', 'callback');
		o.renderWidget = function(section_id) {
			var btns = api.CALLBACK_TEMPLATES.map(function(tpl) {
				return E('button', {
					'type': 'button',
					'class': 'btn cbi-button cbi-button-neutral',
					'style': 'padding:1px 8px;font-size:12px;',
					'click': function(ev) {
						ev.preventDefault();
						var inputEl = document.getElementById('widget.cbid.lumen.' + section_id + '.ext_param');
						if (inputEl) {
							inputEl.value = tpl.url;
							inputEl.dispatchEvent(new Event('change', { bubbles: true }));
						}
					}
				}, tpl.label);
			});
			return E('div', { 'style': 'display:flex;flex-wrap:wrap;gap:6px;' }, btns);
		};

		o = s.taboption('basic', form.Value, 'ttl', _('TTL (秒)'));
		o.datatype = 'uinteger';
		o.default = '120';
		o.modalonly = true;

		/* IPv6 Tab */
		o = s.taboption('ipv6', form.Flag, 'ipv6_enable', _('启用 IPv6 (AAAA 记录)'),
			_('自动过滤 PPPoE 重拨残留的 deprecated 旧前缀，仅选取有效 2000::/3 公网单播地址。'));
		o.default = '1';
		o.modalonly = true;

		o = s.taboption('ipv6', form.ListValue, 'ipv6_source', _('地址来源'));
		o.value('iface', _('网卡接口读取 (推荐)'));
		o.value('url', _('外部 URL 探测'));
		o.value('cmd', _('自定义脚本命令'));
		o.default = 'iface';
		o.modalonly = true;
		o.depends('ipv6_enable', '1');

		o = s.taboption('ipv6', form.Value, 'ipv6_iface', _('读取接口'));
		api.populateIfaceChoices(o, latestSt, true);
		o.default = 'auto';
		o.modalonly = true;
		o.depends({ ipv6_enable: '1', ipv6_source: 'iface' });

		o = s.taboption('ipv6', form.Value, 'ipv6_url', _('探测 URL'));
		o.optional = true;
		o.placeholder = '6.ipw.cn';
		o.modalonly = true;
		o.depends({ ipv6_enable: '1', ipv6_source: 'url' });

		o = s.taboption('ipv6', form.Value, 'ipv6_cmd', _('获取命令'),
			_('仅限管理员配置：以系统权限在隔离句柄与 8 秒超时约束下执行，提取公网 IPv6 地址（最长 256 字符）。'));
		o.optional = true;
		o.modalonly = true;
		o.maxlength = 256;
		o.depends({ ipv6_enable: '1', ipv6_source: 'cmd' });

		o = s.taboption('ipv6', form.Value, 'ipv6_match', _('匹配规则 (@序号 / 正则表达式)'),
			_('留空默认使用第一个地址；@1、@2... 选择第 N 个候选地址；其他内容按正则表达式匹配地址（建议用 ^ 和 $ 锚定）。对网卡接口、URL 探测与自定义命令均生效。'));
		o.optional = true;
		o.placeholder = '@1 或 ^2408:';
		o.modalonly = true;
		o.depends('ipv6_enable', '1');

		o = s.taboption('ipv6', form.DummyValue, '_ipv6_probe', _('候选地址 / 使用地址'));
		o.modalonly = true;
		o.depends('ipv6_enable', '1');
		o.renderWidget = function(section_id) {
			return renderIpProbeWidget(section_id, 6);
		};

		/* IPv4 Tab */
		o = s.taboption('ipv4', form.Flag, 'ipv4_enable', _('启用 IPv4 (A 记录)'),
			_('宽带无公网 IPv4（如 100.64.0.0/10 大内网）时请保持关闭，以免外部双栈客户端误连不可达地址。'));
		o.default = '0';
		o.modalonly = true;

		o = s.taboption('ipv4', form.ListValue, 'ipv4_source', _('地址来源'));
		o.value('iface', _('网卡接口读取'));
		o.value('url', _('外部 URL 探测'));
		o.value('cmd', _('自定义脚本命令'));
		o.default = 'iface';
		o.modalonly = true;
		o.depends('ipv4_enable', '1');

		o = s.taboption('ipv4', form.Value, 'ipv4_iface', _('读取接口'));
		api.populateIfaceChoices(o, latestSt, false);
		o.default = 'wan';
		o.modalonly = true;
		o.depends({ ipv4_enable: '1', ipv4_source: 'iface' });

		o = s.taboption('ipv4', form.Value, 'ipv4_url', _('探测 URL'));
		o.optional = true;
		o.placeholder = '4.ipw.cn';
		o.modalonly = true;
		o.depends({ ipv4_enable: '1', ipv4_source: 'url' });

		o = s.taboption('ipv4', form.Value, 'ipv4_cmd', _('获取命令'),
			_('仅限管理员配置：以系统权限在隔离句柄与 8 秒超时约束下执行，提取公网 IPv4 地址（最长 256 字符）。'));
		o.optional = true;
		o.modalonly = true;
		o.maxlength = 256;
		o.depends({ ipv4_enable: '1', ipv4_source: 'cmd' });

		o = s.taboption('ipv4', form.Value, 'ipv4_match', _('匹配规则 (@序号 / 正则表达式)'),
			_('留空默认使用第一个地址；@1、@2... 选择第 N 个候选地址；其他内容按正则表达式匹配地址（建议用 ^ 和 $ 锚定）。对网卡接口、URL 探测与自定义命令均生效。'));
		o.optional = true;
		o.placeholder = '@1 或 ^203\\.';
		o.modalonly = true;
		o.depends('ipv4_enable', '1');

		o = s.taboption('ipv4', form.DummyValue, '_ipv4_probe', _('候选地址 / 使用地址'));
		o.modalonly = true;
		o.depends('ipv4_enable', '1');
		o.renderWidget = function(section_id) {
			return renderIpProbeWidget(section_id, 4);
		};

		o = s.option(form.DummyValue, '_ddns_live', _('状态'));
		o.modalonly = false;
		o.textvalue = renderDdnsLiveCell;

		return m.render().then(function(formEl) {
			return E('div', {}, [ topHost, formEl ]);
		});
	}
});
