// Deliberately not JavaScript's grammar: bounded fixture grammar, no dependencies.
export function parseClosureSource(source) {
  function refuse(at) { throw Error('Outside bounded closure source at ' + at) }
  if (typeof source !== 'string' || source.length > 4096) refuse('length')
  const tokens = [], lexer = /[ \t\r\n]+|=>|\+\+|\+=|[A-Za-z][A-Za-z0-9]*|[0-9]+|[{}();,<+=?:]/gy
  for(let pos=0;pos<source.length;) {
    lexer.lastIndex=pos
    const token=lexer.exec(source)
    if(!token)refuse(pos)
    if(!/^\s/.test(token[0]))tokens.push(token[0])
    pos=lexer.lastIndex
  }
  if(tokens.length>384)refuse('token budget')
  let at=0, sites=0, depth=0
  const peek=()=>tokens[at], eat=t=>peek()===t?(at++,true):false
  const take=t=>{if(!eat(t))refuse(at)}
  const sequence=(...ts)=>ts.forEach(take)
  const reserved=new Set(['let','const','async','await','pause','return','throw','if','else','try','catch','finally','for','break','continue','export','observe','make','work','sequence'])
  function word(){const s=peek();if(!s||!/^([A-Za-z][A-Za-z0-9]*)$/.test(s)||reserved.has(s))refuse(at);at++;return s}
  function integer(){const s=peek();if(!s||!/^(0|[1-9][0-9]{0,3})$/.test(s))refuse(at);at++;return Number(s)}
  function syntax(f){if(++depth>24)refuse('depth');const out=f();depth--;return out}
  function atom(){
    if(eat('(')){const e=expr();take(')');return e}
    if(/^[0-9]/.test(peek()??''))return integer()
    const name=word()
    if(eat('(')){take(')');return ['call',name]}
    return name
  }
  function sum(){let e=atom();while(eat('+'))e=['+',e,atom()];return e}
  function expr(){return syntax(()=>{let e=sum();if(eat('<'))e=['<',e,sum()];if(eat('?')){const yes=expr();take(':');e=['?',e,yes,expr()]}return e})}
  function awaitSite(){
    sequence('await','pause','(')
    const label=integer();if(label!==0&&label!==1)refuse(at)
    take(')')
    return ++sites
  }
  function block(){return syntax(()=>{take('{');const out=[];while(!eat('}')){out.push(...stmt());eat(';')}return out})}
  function branch(){return peek()==='{'?block():stmt()}
  function stmt(){return syntax(()=>{
    if(eat('let')){const n=word();take('=');return [['let',n,expr()]]}
    if(eat('const')){
      const n=word();take('=')
      if(peek()==='await')return [['await',n,awaitSite()]]
      sequence('(',')','=>');return [['closure',n,word()]]
    }
    if(peek()==='await')return [['await',null,awaitSite()]]
    if(eat('return')){
      const value=expr()
      if(!eat('+='))return [['return',value]]
      if(value!=='x')refuse(at)
      return [['set',value,['+',value,expr()]],['return',value]]
    }
    if(eat('throw')){
      // Current authored fixtures locate source throw immediately after await site 1.
      if(sites!==1)refuse(at)
      return [['throw',expr(),1]]
    }
    if(eat('if')){take('(');const cond=expr();take(')');const yes=branch();return [['if',cond,yes,eat('else')?branch():[]]]}
    if(eat('try')){
      const body=block()
      let handler=null, cleanup=null
      if(eat('catch')){take('(');const binding=word();take(')');handler=[binding,block()]}
      if(eat('finally'))cleanup=block()
      if(!handler&&!cleanup)refuse(at)
      return [['try',body,handler,cleanup]]
    }
    if(eat('for')){
      sequence('(','let','i','=','0',';','i','<')
      const n=integer();if(n<1||n>3)refuse(at)
      sequence(';','i','++',')')
      return [['repeat',n,block()]]
    }
    if(eat('break'))return [['break']]
    if(eat('continue'))return [['continue']]
    const n=word();take('=');return [['set',n,expr()]]
  })}
  sequence('const','make','=','(','x',')','=>','async','(','delta',')','=>')
  const body=block();eat(';')
  sequence('const','work','=','make','(');const capture=integer();take(')');eat(';')
  sequence('export','let','sequence','=');const initial=integer();eat(';')
  sequence('observe','(','sequence',')');eat(';')
  sequence('sequence','=','await','work','(');const argument=integer();take(')');eat(';')
  sequence('observe','(','sequence',')');eat(';')
  if(at!==tokens.length||sites<1||sites>3)refuse(at)
  return {body,capture,argument,initial}
}
