import { useEffect, useRef, useState } from 'react'
import { Link, useParams } from 'react-router-dom'
import Papa from 'papaparse'
import './Livro.css'

const PLANILHA_URL =
  'https://docs.google.com/spreadsheets/d/e/2PACX-1vQ3kpBfZlGs7DosCsSz5t8uVhbxvFO9LZ553bHPACLCLQtwoniPoroV2viT-tlvvJDgvkazqS2tpCCn/pub?gid=1392192016&single=true&output=csv'

const API_URL =
  'https://script.google.com/macros/s/AKfycby6nvi6KtXqoLQWYqoykRQJD2ykjAmVGNgd_wiMqKMN5-xdPZeSSMnO5BQLsVqL2Ui4TA/exec'

function normalizarChave(valor) {
  return String(valor ?? '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
}

function criarChaveLivro(livro) {
  return [
    normalizarChave(livro.ano),
    normalizarChave(livro.mes),
    normalizarChave(livro.titulo)
  ].join('|')
}

function consultarJsonp(parametros, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Operação cancelada.', 'AbortError'))
      return
    }

    const callbackName =
      `clubeBiaDetalhe_${Date.now()}_${Math.random().toString(36).slice(2)}`

    const script = document.createElement('script')
    let concluido = false
    let timeoutId

    function limpar() {
      if (timeoutId) window.clearTimeout(timeoutId)
      delete window[callbackName]
      script.remove()
      signal?.removeEventListener('abort', cancelar)
    }

    function finalizar(callback, valor) {
      if (concluido) return
      concluido = true
      limpar()
      callback(valor)
    }

    function cancelar() {
      finalizar(
        reject,
        new DOMException('Operação cancelada.', 'AbortError')
      )
    }

    window[callbackName] = (dados) => finalizar(resolve, dados)

    script.onerror = () => {
      finalizar(reject, new Error('Não foi possível consultar a API do clube.'))
    }

    timeoutId = window.setTimeout(() => {
      finalizar(reject, new Error('A consulta à API demorou demais para responder.'))
    }, 15000)

    signal?.addEventListener('abort', cancelar, { once: true })

    const query = new URLSearchParams({
      ...parametros,
      callback: callbackName
    })

    script.src = `${API_URL}?${query.toString()}`
    document.head.appendChild(script)
  })
}

function renderizarCoracoes(nota) {
  const notaArredondada = Math.round(Number(nota))

  if (
    !Number.isFinite(notaArredondada) ||
    notaArredondada < 1 ||
    notaArredondada > 5
  ) {
    return null
  }

  return (
    <span className="livro-detalhe-coracoes" aria-hidden="true">
      {'♥'.repeat(notaArredondada)}
      <span>{'♡'.repeat(5 - notaArredondada)}</span>
    </span>
  )
}

function Livro() {
  const { id } = useParams()
  const [livro, setLivro] = useState(null)
  const [avaliacoes, setAvaliacoes] = useState(null)
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [notaSelecionada, setNotaSelecionada] = useState('')
  const [nome, setNome] = useState('')
  const [sobrenome, setSobrenome] = useState('')
  const [senha, setSenha] = useState('')
  const [comentarioTexto, setComentarioTexto] = useState('')
  const [spoiler, setSpoiler] = useState(false)
  const [respostaTexto, setRespostaTexto] = useState('')
  const [comentarioRespondido, setComentarioRespondido] = useState('')
  const [formularioAberto, setFormularioAberto] = useState(false)
  const [dadosEnvio, setDadosEnvio] = useState({})
  const [mensagemEnvio, setMensagemEnvio] = useState('')
  const [erroEnvio, setErroEnvio] = useState('')
  const [envioPendente, setEnvioPendente] = useState(false)
  const formularioOcultoRef = useRef(null)
  const iframeRef = useRef(null)
  const envioPendenteRef = useRef(false)

  useEffect(() => {
    const controlador = new AbortController()

    async function carregarLivro() {
      setCarregando(true)
      setErro('')
      setLivro(null)
      setAvaliacoes(null)

      try {
        const [respostaPlanilha, respostaLista, respostaAvaliacoes] =
          await Promise.all([
            fetch(PLANILHA_URL, { signal: controlador.signal }),
            consultarJsonp({ acao: 'leituras' }, controlador.signal),
            consultarJsonp({ idLeitura: id }, controlador.signal)
          ])

        if (!respostaPlanilha.ok) {
          throw new Error('Não foi possível acessar os dados do livro.')
        }

        if (!respostaLista?.sucesso || !Array.isArray(respostaLista.leituras)) {
          throw new Error(
            respostaLista?.mensagem || 'Não foi possível localizar a leitura.'
          )
        }

        if (!respostaAvaliacoes?.sucesso) {
          throw new Error(
            respostaAvaliacoes?.mensagem || 'Não foi possível carregar as avaliações.'
          )
        }

        const leituraApi = respostaLista.leituras.find(
          (leitura) => leitura.id === id
        )

        if (!leituraApi) {
          throw new Error('Este livro não foi encontrado na estante.')
        }

        const csv = await respostaPlanilha.text()
        const resultado = Papa.parse(csv, {
          header: true,
          skipEmptyLines: true
        })

        const linhaLivro = resultado.data.find((linha) => {
          const candidato = {
            ano: linha['Ano'],
            mes: linha['Mês'],
            titulo: linha['Título']
          }

          return criarChaveLivro(candidato) === criarChaveLivro(leituraApi)
        })

        if (!linhaLivro) {
          throw new Error(
            'Encontramos o livro na API, mas não localizamos seus detalhes na planilha Dados do site.'
          )
        }

        setLivro({
          id: leituraApi.id,
          ano: String(linhaLivro['Ano'] ?? '').trim(),
          mes: String(linhaLivro['Mês'] ?? '').trim(),
          titulo: String(linhaLivro['Título'] ?? '').trim(),
          autor: String(linhaLivro['Autor'] ?? '').trim(),
          avaliacaoHistorica: String(linhaLivro['Avaliação'] ?? '').trim(),
          capa: String(linhaLivro['URL da capa'] ?? '').trim(),
          status: String(linhaLivro['Status'] ?? '').trim(),
          linkMaratona: String(linhaLivro['Link Maratona'] ?? '').trim(),
          generoLiterario: String(linhaLivro['Gênero literário'] ?? '').trim(),
          pais: String(linhaLivro['País'] ?? '').trim(),
          idiomaOriginal: String(linhaLivro['Idioma original'] ?? '').trim(),
          generoAutor: String(linhaLivro['Gênero do autor'] ?? '').trim()
        })

        setAvaliacoes(respostaAvaliacoes)
      } catch (erroConsulta) {
        if (erroConsulta.name !== 'AbortError') {
          console.error(erroConsulta)
          setErro(
            erroConsulta.message || 'Não foi possível carregar esta página agora.'
          )
        }
      } finally {
        if (!controlador.signal.aborted) {
          setCarregando(false)
        }
      }
    }

    carregarLivro()

    return () => controlador.abort()
  }, [id])

  useEffect(() => {
    if (envioPendente && formularioOcultoRef.current) {
      formularioOcultoRef.current.submit()
    }
  }, [envioPendente, dadosEnvio])

  async function atualizarDepoisDoEnvio() {
    try {
      const dados = await consultarJsonp({ idLeitura: id })
      if (!dados?.sucesso) {
        throw new Error(dados?.mensagem || 'Não foi possível atualizar os comentários.')
      }
      const contribuicaoConfirmada = dadosEnvio.tipo === 'resposta'
        ? dados.comentarios.some(comentario =>
            comentario.id === dadosEnvio.idComentario &&
            Array.isArray(comentario.respostas) &&
            comentario.respostas.some(resposta =>
              resposta.nome === nome.trim().split(/\\s+/)[0] &&
              resposta.resposta === String(dadosEnvio.resposta || '').trim()
            )
          )
        : dados.comentarios.some(comentario =>
            comentario.nome === nome.trim().split(/\\s+/)[0] &&
            comentario.comentario === String(dadosEnvio.comentario || '').trim()
          )

      setAvaliacoes(dados)
      if (!contribuicaoConfirmada) {
        setErroEnvio('Não consegui confirmar o envio. Confira se os dados estão corretos e tente novamente.')
        setMensagemEnvio('')
        return
      }

      setMensagemEnvio('Contribuição publicada! Obrigada por participar.')
      setErroEnvio('')
      setComentarioTexto('')
      setRespostaTexto('')
      setNotaSelecionada('')
      setSpoiler(false)
      setComentarioRespondido('')
      setSenha('')
    } catch (erroAtualizacao) {
      setErroEnvio(
        'O envio foi concluído, mas não consegui atualizar a página. Atualize o navegador em instantes.'
      )
    }
  }

  function prepararEnvio(evento, campos) {
    evento.preventDefault()
    setMensagemEnvio('')
    setErroEnvio('')
    setDadosEnvio(campos)
    envioPendenteRef.current = true
    setEnvioPendente(true)
  }

  function lidarComRespostaDoIframe() {
    if (!envioPendenteRef.current) return
    envioPendenteRef.current = false
    setEnvioPendente(false)
    atualizarDepoisDoEnvio()
  }

  function enviarContribuicao(evento) {
    if (!nome.trim() || !sobrenome.trim() || !senha.trim()) {
      evento.preventDefault()
      setErroEnvio('Preencha seu nome, sobrenome e a senha do clube.')
      return
    }
    if (Number(livro?.ano) >= 2026 && !notaSelecionada) {
      evento.preventDefault()
      setErroEnvio('Escolha uma nota para esta leitura.')
      return
    }
    if (!comentarioTexto.trim()) {
      evento.preventDefault()
      setErroEnvio('Escreva seu comentário antes de enviar.')
      return
    }

    prepararEnvio(evento, {
      nome,
      sobrenome,
      senha,
      idLeitura: id,
      nota: Number(livro.ano) >= 2026 ? notaSelecionada : '',
      comentario: comentarioTexto,
      spoiler: spoiler ? 'Sim' : 'Não'
    })
  }

  function enviarResposta(evento, comentario) {
    if (!nome.trim() || !sobrenome.trim() || !senha.trim()) {
      evento.preventDefault()
      setErroEnvio('Preencha seu nome, sobrenome e a senha do clube antes de responder.')
      return
    }
    if (!respostaTexto.trim()) {
      evento.preventDefault()
      setErroEnvio('Escreva sua resposta antes de enviar.')
      return
    }

    prepararEnvio(evento, {
      tipo: 'resposta',
      nome,
      sobrenome,
      senha,
      idLeitura: id,
      idComentario: comentario.id,
      resposta: respostaTexto
    })
  }

  if (carregando) {
    return (
      <main className="pagina-livro">
        <p className="livro-detalhe-mensagem">Carregando nosso livrinho... 📚</p>
      </main>
    )
  }

  if (erro || !livro || !avaliacoes) {
    return (
      <main className="pagina-livro">
        <p className="livro-detalhe-mensagem" role="alert">
          {erro || 'Não foi possível encontrar este livro.'}
        </p>
        <Link className="livro-voltar" to="/nossa-estante">
          ← Voltar à Nossa Estante
        </Link>
      </main>
    )
  }

  const notaHistorica = Number(livro.avaliacaoHistorica)
  const temNotaHistorica =
    livro.avaliacaoHistorica !== '' &&
    Number.isInteger(notaHistorica) &&
    notaHistorica >= 1 &&
    notaHistorica <= 5

  const informacoes = [
    ['Gênero literário', livro.generoLiterario],
    ['País', livro.pais],
    ['Idioma original', livro.idiomaOriginal],
    ['Gênero do autor', livro.generoAutor]
  ].filter(([, valor]) => valor)

  const anoLeitura = Number(livro.ano)
  const mesLeitura = Number(String(livro.id).split('-')[1])
  const agoraBrasil = new Date(
    new Date().toLocaleString('en-US', { timeZone: 'America/Sao_Paulo' })
  )
  const periodoLiberado =
    anoLeitura < 2026 ||
    anoLeitura < agoraBrasil.getFullYear() ||
    (anoLeitura === agoraBrasil.getFullYear() &&
      mesLeitura <= agoraBrasil.getMonth() + 1)

  return (
    <main className="pagina-livro">
      <form
        ref={formularioOcultoRef}
        className="livro-formulario-oculto"
        action={API_URL}
        method="POST"
        target="clube-bia-envio"
      >
        {Object.entries(dadosEnvio).map(([campo, valor]) => (
          <input key={campo} type="hidden" name={campo} value={valor} />
        ))}
      </form>
      <iframe
        ref={iframeRef}
        name="clube-bia-envio"
        title="Envio seguro para o clube"
        className="livro-iframe-oculto"
        onLoad={lidarComRespostaDoIframe}
      />

      <Link className="livro-voltar" to="/nossa-estante">
        ← Voltar à Nossa Estante
      </Link>

      <section className="livro-detalhe-cabecalho">
        <div className="livro-detalhe-capa">
          {livro.capa ? (
            <img src={livro.capa} alt={`Capa do livro ${livro.titulo}`} />
          ) : (
            <span aria-hidden="true">📖</span>
          )}
        </div>

        <div className="livro-detalhe-resumo">
          <span className="livro-detalhe-periodo">
            {livro.mes} de {livro.ano}
          </span>

          <h1>{livro.titulo}</h1>
          <p className="livro-detalhe-autor">{livro.autor}</p>

          {temNotaHistorica && (
            <div className="livro-nota-historica">
              <span className="livro-detalhe-rotulo">
                Avaliação histórica do clube
              </span>
              {renderizarCoracoes(notaHistorica)}
            </div>
          )}

          {livro.linkMaratona && (
            <a
              className="livro-link-maratona"
              href={livro.linkMaratona}
              target="_blank"
              rel="noreferrer"
            >
              Ver maratona de leitura
            </a>
          )}
        </div>
      </section>

      {informacoes.length > 0 && (
        <section className="livro-detalhe-informacoes">
          <h2>Sobre a leitura</h2>
          <dl>
            {informacoes.map(([rotulo, valor]) => (
              <div key={rotulo}>
                <dt>{rotulo}</dt>
                <dd>{valor}</dd>
              </div>
            ))}
          </dl>
        </section>
      )}

      <section className="livro-comunidade">
        <h2>Avaliações da comunidade</h2>

        {Number(livro.ano) >= 2026 && avaliacoes.totalAvaliacoes > 0 ? (
          <div className="livro-comunidade-resumo">
            <div>
              <strong>
                {Number(avaliacoes.media).toLocaleString('pt-BR', {
                  minimumFractionDigits: 1,
                  maximumFractionDigits: 2
                })}
              </strong>
              <span>de 5</span>
            </div>

            <p>
              {avaliacoes.totalAvaliacoes}{' '}
              {avaliacoes.totalAvaliacoes === 1
                ? 'avaliação'
                : 'avaliações'}
            </p>
          </div>
        ) : null}

        {avaliacoes.comentarios.length > 0 ? (
          <div className="livro-comentarios">
            <h3>O que as leitoras acharam</h3>

            {avaliacoes.comentarios.map((comentario) => (
              <article className="livro-comentario" key={comentario.id}>
                <div className="livro-comentario-cabecalho">
                  <strong>{comentario.nome}</strong>
                  <span>{comentario.data}</span>
                </div>

                {comentario.nota !== null &&
                  comentario.nota !== '' &&
                  Number.isFinite(Number(comentario.nota)) && (
                  <p className="livro-comentario-nota">
                    Nota: {Number(comentario.nota).toLocaleString('pt-BR')} / 5
                  </p>
                )}

                {comentario.spoiler ? (
                  <details className="livro-comentario-spoiler">
                    <summary>Este comentário contém spoiler. Mostrar</summary>
                    <p>{comentario.comentario}</p>
                  </details>
                ) : (
                  <p className="livro-comentario-texto">
                    {comentario.comentario}
                  </p>
                )}

                {Array.isArray(comentario.respostas) && comentario.respostas.length > 0 && (
                  <div className="livro-respostas">
                    {comentario.respostas.map((resposta) => (
                      <div className="livro-resposta" key={resposta.id}>
                        <div className="livro-comentario-cabecalho">
                          <strong>{resposta.nome}</strong>
                          <span>{resposta.data}</span>
                        </div>
                        <p>{resposta.resposta}</p>
                      </div>
                    ))}
                  </div>
                )}

                <button
                  type="button"
                  className="livro-botao-responder"
                  onClick={() => {
                    setComentarioRespondido(
                      comentarioRespondido === comentario.id ? '' : comentario.id
                    )
                    setRespostaTexto('')
                    setErroEnvio('')
                  }}
                >
                  {comentarioRespondido === comentario.id ? 'Cancelar resposta' : 'Responder comentário'}
                </button>

                {comentarioRespondido === comentario.id && (
                  <form
                    className="livro-formulario-resposta"
                    onSubmit={(evento) => enviarResposta(evento, comentario)}
                  >
                    <div className="livro-campos-identificacao">
                      <label>
                        Primeiro nome
                        <input value={nome} onChange={(evento) => setNome(evento.target.value)} maxLength={60} required />
                      </label>
                      <label>
                        Sobrenome
                        <input value={sobrenome} onChange={(evento) => setSobrenome(evento.target.value)} maxLength={100} required />
                      </label>
                      <label className="livro-campo-senha">
                        Senha do clube
                        <input type="password" value={senha} onChange={(evento) => setSenha(evento.target.value)} autoComplete="current-password" required />
                      </label>
                    </div>
                    <label htmlFor={`resposta-${comentario.id}`}>Sua resposta</label>
                    <textarea
                      id={`resposta-${comentario.id}`}
                      value={respostaTexto}
                      onChange={(evento) => setRespostaTexto(evento.target.value)}
                      maxLength={1000}
                      rows={3}
                      placeholder="Escreva sua resposta..."
                      required
                    />
                    <button type="submit" disabled={envioPendente}>
                      {envioPendente ? 'Enviando...' : 'Publicar resposta'}
                    </button>
                  </form>
                )}
              </article>
            ))}
          </div>
        ) : null}

        {periodoLiberado && (
          <>
            <button
              type="button"
              className="livro-botao-abrir-formulario"
              onClick={() => {
                setFormularioAberto((aberto) => !aberto)
                setErroEnvio('')
              }}
              aria-expanded={formularioAberto}
            >
              {formularioAberto
                ? 'Fechar formulário'
                : Number(livro.ano) >= 2026
                  ? 'Avaliar leitura'
                  : 'Comentar leitura'}
            </button>
            {formularioAberto && (
            <form onSubmit={enviarContribuicao}>
              <div className="livro-campos-identificacao">
                <label>
                  Primeiro nome
                  <input value={nome} onChange={(evento) => setNome(evento.target.value)} maxLength={60} required />
                </label>
                <label>
                  Sobrenome
                  <input value={sobrenome} onChange={(evento) => setSobrenome(evento.target.value)} maxLength={100} required />
                </label>
                <label className="livro-campo-senha">
                  Senha do clube
                  <input type="password" value={senha} onChange={(evento) => setSenha(evento.target.value)} autoComplete="current-password" required />
                </label>
              </div>
               {Number(livro.ano) >= 2026 && (
                <fieldset className="livro-escolha-nota">
                  <legend>Sua nota para a leitura</legend>
                  <div className="livro-notas-opcoes">
                    {Array.from({ length: 10 }, (_, indice) => (indice + 1) / 2).map((nota) => (
                      <label key={nota} className={Number(notaSelecionada) === nota ? 'selecionada' : ''}>
                        <input
                          type="radio"
                          name="nota-visivel"
                          value={nota}
                          checked={Number(notaSelecionada) === nota}
                          onChange={(evento) => setNotaSelecionada(evento.target.value)}
                        />
                        {nota.toLocaleString('pt-BR')}
                      </label>
                    ))}
                  </div>
                </fieldset>
              )}
               <label className="livro-campo-comentario">
                Comentário
                <textarea
                  value={comentarioTexto}
                  onChange={(evento) => setComentarioTexto(evento.target.value)}
                  maxLength={2000}
                  rows={5}
                  placeholder="Compartilhe sua impressão sobre o livro..."
                  required
                />
              </label>
               <label className="livro-opcao-spoiler">
                <input type="checkbox" checked={spoiler} onChange={(evento) => setSpoiler(evento.target.checked)} />
                Meu comentário contém spoiler
              </label>
               <button type="submit" className="livro-botao-enviar" disabled={envioPendente}>
                {envioPendente ? 'Enviando...' : Number(livro.ano) >= 2026 ? 'Enviar avaliação' : 'Publicar comentário'}
              </button>
            </form>
            )}
          </>
        )}
        {!periodoLiberado && (
          <p className="livro-formulario-introducao">
            A participação nesta leitura será liberada no primeiro dia do mês correspondente.
          </p>
        )}
        {mensagemEnvio && <p className="livro-mensagem-sucesso" role="status">{mensagemEnvio}</p>}
        {erroEnvio && <p className="livro-mensagem-erro" role="alert">{erroEnvio}</p>}
      </section>
    </main>
  )
}

export default Livro
