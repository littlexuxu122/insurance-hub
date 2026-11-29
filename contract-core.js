/* Pure local text processing. Never treats a document as an instruction. */
(function(root){
 const normalize=text=>String(text||'').normalize('NFKC').replace(/\r/g,'').replace(/[\t\u00a0]+/g,' ').replace(/[ \u3000]+/g,' ').replace(/([\u4e00-\u9fff]) +(?=[\u4e00-\u9fff])/g,'$1').replace(/(\d) +(?=[万元])/g,'$1').replace(/\n{3,}/g,'\n\n').trim();
 function redact(text,extra=[]){
  let output=normalize(text),findings=[],names=new Set(extra.map(x=>x.trim()).filter(x=>x.length>=2));
  const nameRe=/(?:^|\n)(?:投保人|被保险人|受益人|客户姓名|姓名|紧急联系人)\s*[:：]?\s*([\u4e00-\u9fff·]{2,12}|[A-Za-z][A-Za-z .-]{2,40})/g;
  for(const m of output.matchAll(nameRe)){const n=m[1].split(/(?:性别|年龄|证件|出生|关系)/)[0].trim();if(n&&!/^(法定|本人|详见|无|未指定|豁免|保险|发生|应当|可以)/.test(n))names.add(n)}
  function replace(regex,type){output=output.replace(regex,m=>{findings.push({type,count:1});return `[${type}已隐藏]`})}
  // Label-based fields first; OCR errors can make pure numeric matching insufficient.
  replace(/(?:身份证(?:号码|号)?|证件号码|证件号|银行卡号|银行账号|扣款账号|投保单号|保险单号|保单号码|保单号|客户号|联系电话|手机号码?|电话号码?|电子邮箱|邮箱|联系地址|通讯地址|家庭住址|住址|出生日期|出生年月|签名)\s*[:：]\s*[^\n]{1,180}/g,'个人字段');
  replace(/\b[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}\b/gi,'邮箱');
  replace(/\b(?:https?:\/\/|www\.)[^\s<>]+/gi,'链接');
  replace(/(?:\+?86[- ]?)?1[3-9](?:[- ]?\d){9}(?!\d)/g,'手机号');
  replace(/(?:\d[ -]?){17}[\dXx](?!\d)/g,'证件或账号');
  replace(/(?:\d[ -]?){8,30}(?!\d)/g,'长号码');
  replace(/0\d{2,3}[- ]?\d{7,8}(?:-\d{1,6})?/g,'电话');
  replace(/sk-[A-Za-z0-9_-]{12,}/g,'密钥');
  for(const name of [...names].sort((a,b)=>b.length-a.length)){if(output.includes(name)){output=output.split(name).join('[人员已隐藏]');findings.push({type:'人员',count:1})}}
  return {text:output,findings,names:[...names],count:findings.length};
 }
 const benefitNames=['重大疾病额外给付','重大疾病保险金','中症疾病保险金','轻症疾病保险金','恶性肿瘤关爱保险金','恶性肿瘤保险金','住院医疗保险金','一般医疗保险金','意外医疗保险金','意外身故保险金','身故保险金','全残保险金','被保险人豁免','投保人豁免','住院津贴','就医协助'];
 function extract(pages){
  const fields={},benefits=[],seen=new Set();
  const rules={name:/(?:^|\n)\s*(?:产品名称|保险名称|险种名称|险种)\s*[:：]?\s*([^\n]{3,80})/,company:/(?:^|\n)\s*(?:保险公司|保险人|承保公司)\s*[:：]?\s*([^\n]{2,60})/,premium:/(?:^|\n)\s*(?:每期保费|期交保费|年交保费|保险费|保费)\s*[:：]?\s*[¥￥]?\s*([\d,，]+(?:\.\d{1,2})?\s*元?)/,frequency:/(?:^|\n)\s*(?:缴费频率|缴费方式|缴费类型|交费方式)\s*[:：]?\s*(年交|年缴|月交|月缴|季交|半年交|趸交|一次性交清)/,paymentTerm:/(?:^|\n)\s*(?:缴费期限|缴费年限|交费期间|交费年期)\s*[:：]?\s*([^\n]{1,30})/,term:/(?:^|\n)\s*(?:保险期间|保障期限|保障期间)\s*[:：]?\s*([^\n]{1,100})/,startDate:/(?:^|\n)\s*(?:生效日期|保险起期|起保日期|合同生效日)\s*[:：]?\s*(\d{4}[年/.-]\d{1,2}[月/.-]\d{1,2}日?)/};
  pages.forEach(p=>{const t=normalize(p.text);for(const [key,re] of Object.entries(rules)){const m=t.match(re);if(m){const value=m[1].trim();if(!fields[key])fields[key]={value,page:p.page,quote:m[0],conflict:false};else if(fields[key].value!==value)fields[key].conflict=true}}
   for(const line of t.split('\n')){if(!fields.name&&line.length<90&&!/保险责任|保险金|本合同|保险条款/.test(line)&&/(?:重大疾病|医疗|意外伤害|终身寿险|两全|年金)保险/.test(line))fields.name={value:line.replace(/条款.*$/,''),page:p.page,quote:line,conflict:false}}
   const lines=t.split('\n');for(let i=0;i<lines.length;i++){const line=lines[i];const name=benefitNames.find(n=>line.includes(n));if(!name)continue;const scope=lines.slice(i,Math.min(lines.length,i+3)).join('\n');const excluded=/(不含|未投保|不投保|未选择|不承担)/.test(line);const optional=/可选|可附加/.test(line);const amount=line.match(/(?:人民币\s*)?[¥￥]?\s*\d[\d,，]*(?:\.\d+)?\s*(?:万元|元|%|次)/)?.[0]?.trim()||'';
    const sig=name+'|'+amount+'|'+excluded;if(seen.has(sig))continue;seen.add(sig);benefits.push({kind:'保障责任',name,amount,conditions:`${excluded?'本段标有不含／不承担，不能视为已投保。':optional?'本段标有可选，是否投保待核对。':''}来自第 ${p.page} 页；适用条件、次数和免责请核对原文。`,page:p.page,quote:scope.slice(0,500),excluded,optional})}
  });
  let name=fields.name?.value||'未识别名称的保险合同';let type=/重疾|重大疾病/.test(name)?'重疾险':/医疗/.test(name)?'医疗险':/意外/.test(name)?'意外险':/寿险/.test(name)?'寿险':/年金|两全/.test(name)?'年金 / 储蓄':'其他';
  return {name,type,fields,benefits:benefits.slice(0,100),warnings:['自动提取是待核对摘要，不表示相关责任已经投保。',...(pages.some(p=>p.ocr)?['包含 OCR 页面，识别可能漏字或错字。']:[]),...(Object.values(fields).some(f=>f.conflict)?['同一字段出现不同值，请核对是否含多份保单或示例。']:[])]};
 }
 function retrieve(pages,question){
  const q=normalize(question);const groups=[['住院','医疗','报销','医院','免赔'],['癌症','恶性肿瘤','癌'],['等待期','生效','观察期'],['续保','续费','缴费','交费','保险费'],['免责','不赔','不承担','责任免除'],['身故','死亡','受益人'],['重疾','重大疾病'],['退保','现金价值','解除合同']];
  const terms=new Set(q.match(/[\u4e00-\u9fff]{2,}|[a-zA-Z]{3,}|\d+/g)||[]);for(const g of groups)if(g.some(t=>q.includes(t)))g.forEach(t=>terms.add(t));for(const m of q.matchAll(/[\u4e00-\u9fff]{2,}/g))for(let i=0;i<m[0].length-1;i++)terms.add(m[0].slice(i,i+2));
  const snippets=[];for(const p of pages){const text=normalize(p.text);for(let i=0;i<text.length;i+=500){const chunk=text.slice(Math.max(0,i-80),i+620);let score=0;for(const term of terms)if(chunk.includes(term))score+=term.length>2?4:1;if(score)snippets.push({page:p.page,text:chunk,score,ocr:!!p.ocr})}}
  return snippets.sort((a,b)=>b.score-a.score).slice(0,6);
 }
 const api={normalize,redact,extract,retrieve};root.ContractCore=api;if(typeof module!=='undefined')module.exports=api;
})(globalThis);
