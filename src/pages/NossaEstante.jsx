import { useEffect, useMemo, useState } from 'react'
import Papa from 'papaparse'
import LivroCard from '../components/LivroCard'
import './NossaEstante.css'

const PLANILHA_URL =
  'https://docs.google.com/spreadsheets/d/e/2PACX-1vQ3kpBfZlGs7DosCsSz5t8uVhbxvFO9LZ553bHPACLCLQtwoniPoroV2viT-tlvvJDgvkazqS2tpCCn/pub?gid=1392192016&single=true&output=csv'

const API_URL =
  'https://script.google.com/macros/s/AKfycby6nvi6KtXqoLQWYqoykRQJD2ykjAmVGNgd_wiMqKMN5-xdPZeSSMnO5BQLsVqL2Ui4TA/exec'

// Normaliza acentos, espaços e maiúsculas para relacionar as duas fontes.
function normalizarChave(valor) {
  return String(valor ?? '')
    .trim()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
}

function obterNumeroMes(numero, mes) {
  const numeroInformado = Number(String(numero ?? '').trim())

  if (numeroInformado >= 1 && numeroInformado <= 12) {
    return numeroInformado
  }

  const meses = {
    janeiro: 1,
    fevereiro: 2,
    marco: 3,
    abril: 4,
    maio: 5,
    junho: 6,
    julho: 7,
    agosto: 8,
    setembro: 9,
    outubro: 10,
    novembro: 11,
    dezembro: 12
  }

  return meses[normalizarChave(mes)] || 0
}


function criarChaveLivro(livro) {
  return [
    normalizarChave(livro.ano),
    normalizarChave(livro.mes),
    normalizarChave(livro.titulo)
  ].join('|')
}

// Consulta a API pública do Apps Script por JSONP, evitando problemas de CORS.
function consultarJsonp(parametros, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(new DOMException('Operação cancelada.', 'AbortError'))
      return
    }

    const callbackName =
      `clubeBiaMedia_${Date.now()}_${Math.random().toString(36).slice(2)}`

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
      finalizar(reject, new Error('Não foi possível consultar a média comunitária.'))
    }

    timeoutId = window.setTimeout(() => {
      finalizar(reject, new Error('A consulta da média demorou demais para responder.'))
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

function NossaEstante() {
  const [livros, setLivros] = useState([])
  const [anoSelecionado, setAnoSelecionado] = useState('Todos')
  const [carregando, setCarregando] = useState(true)
  const [erro, setErro] = useState('')
  const [ordemSelecionada, setOrdemSelecionada] = useState('recentes')

  useEffect(() => {
    const controlador = new AbortController()

    async function carregarLivros() {
      try {
        const [respostaPlanilha, respostaApi] = await Promise.all([
          fetch(PLANILHA_URL, { signal: controlador.signal }),
          consultarJsonp({ acao: 'leituras' }, controlador.signal)
        ])

        if (!respostaPlanilha.ok) {
          throw new Error('Não foi possível acessar a planilha.')
        }

        if (!respostaApi?.sucesso || !Array.isArray(respostaApi.leituras)) {
          throw new Error(
            respostaApi?.mensagem || 'A API não retornou a lista de leituras.'
          )
        }

        const csv = await respostaPlanilha.text()

        const resultado = Papa.parse(csv, {
          header: true,
          skipEmptyLines: true
        })

        const idsPorChave = new Map(
          respostaApi.leituras.map((leitura) => [
            criarChaveLivro(leitura),
            leitura.id
          ])
        )

        const livrosOrganizados = resultado.data
          .map((linha) => {
            const livroBase = {
              ano: String(linha['Ano'] ?? '').trim(),
              
              mes: String(linha['Mês'] ?? '').trim(),
              mesNumero: obterNumeroMes(linha['Mês Nº'], linha['Mês']),
              titulo: String(linha['Título'] ?? '').trim(),
              autor: String(linha['Autor'] ?? '').trim(),

              // Nota provisória/histórica da planilha, usada como alternativa.
              avaliacao: String(
                linha['Avaliação'] ?? linha['Avaliação (1–5)'] ?? ''
              ).trim(),
              capa: String(linha['URL da capa'] ?? '').trim(),
              status: String(linha['Status'] ?? '').trim(),
              linkMaratona: String(linha['Link Maratona'] ?? '').trim()
            }

            return {
              ...livroBase,
              id: idsPorChave.get(criarChaveLivro(livroBase)) || '',
              avaliacaoComunitaria: null,
              totalAvaliacoes: 0
            }
          })
          .filter((livro) =>
            livro.titulo &&
            livro.status.toLowerCase() === 'publicado'
          )

        const livrosSemId = livrosOrganizados.filter((livro) => !livro.id)

        if (livrosSemId.length > 0) {
          console.warn(
            'Alguns livros da aba Dados do site não foram relacionados a um ID da API:',
            livrosSemId.map((livro) => livro.titulo)
          )
        }

        // Só consulta médias dos livros de 2026 em diante.
        // Se não houver votos ou a consulta falhar, a nota provisória da planilha permanece.
        const livrosElegiveis = livrosOrganizados.filter(
          (livro) => Number(livro.ano) >= 2026 && livro.id
        )

        const resultadosMedias = await Promise.allSettled(
          livrosElegiveis.map(async (livro) => {
            const dados = await consultarJsonp(
              { idLeitura: livro.id },
              controlador.signal
            )

            if (!dados?.sucesso) {
              throw new Error(
                dados?.mensagem || `Não foi possível consultar ${livro.titulo}.`
              )
            }

            return {
              id: livro.id,
              media: Number(dados.media),
              total: Number(dados.totalAvaliacoes) || 0
            }
          })
        )

        if (controlador.signal.aborted) return

        const mediasPorId = new Map()

        resultadosMedias.forEach((resultadoMedia) => {
          if (resultadoMedia.status !== 'fulfilled') return

          const { id, media, total } = resultadoMedia.value

          if (total > 0 && Number.isFinite(media)) {
            mediasPorId.set(id, { media, total })
          }
        })

        const livrosComMedias = livrosOrganizados.map((livro) => {
          const dadosMedia = mediasPorId.get(livro.id)

          if (Number(livro.ano) >= 2026 && dadosMedia) {
            return {
              ...livro,
              avaliacaoComunitaria: dadosMedia.media,
              totalAvaliacoes: dadosMedia.total
            }
          }

          return livro
        })

        setLivros(livrosComMedias)
      } catch (erroConsulta) {
        if (erroConsulta.name !== 'AbortError') {
          console.error(erroConsulta)
          setErro('Não foi possível carregar os livros agora. Tente novamente em instantes.')
        }
      } finally {
        if (!controlador.signal.aborted) {
          setCarregando(false)
        }
      }
    }

    carregarLivros()

    return () => controlador.abort()
  }, [])

  const anos = [
    'Todos',
    ...new Set(livros.map((livro) => livro.ano).filter(Boolean))
  ]

  const livrosFiltrados = useMemo(() => {
    const livrosDoAno = anoSelecionado === 'Todos'
      ? livros
      : livros.filter((livro) => livro.ano === anoSelecionado)

    const livrosComIndice = livrosDoAno.map((livro, indice) => ({
      livro,
      indiceOriginal: indice
    }))

    if (ordemSelecionada === 'original') {
      return livrosComIndice.map((item) => item.livro)
    }

    return livrosComIndice
      .sort((a, b) => {
        const dataA =
          Number(a.livro.ano) * 100 + Number(a.livro.mesNumero || 0)
        const dataB =
          Number(b.livro.ano) * 100 + Number(b.livro.mesNumero || 0)

        return ordemSelecionada === 'recentes'
          ? dataB - dataA
          : dataA - dataB
      })
      .map((item) => item.livro)
  }, [livros, anoSelecionado, ordemSelecionada])

  return (
    <main className="nossa-estante">
      <section className="estante-introducao">
        <h1>Nossa Estante ♡</h1>

        <p>
          Os livros que marcaram a história do nosso clube.
        </p>
      </section>

      {carregando && (
        <p className="estante-mensagem">
          Carregando nossos livrinhos... 📚
        </p>
      )}

      {erro && (
        <p className="estante-mensagem" role="alert">
          {erro}
        </p>
      )}

      {!carregando && !erro && (
        <>
          <div className="estante-controles">
            <div className="estante-filtros">
              {anos.map((ano) => (
                <button
                  key={ano}
                  type="button"
                  className={anoSelecionado === ano ? 'ativo' : ''}
                  onClick={() => setAnoSelecionado(ano)}
                >
                  {ano}
                </button>
              ))}
            </div>

            <label className="estante-ordenacao">
              <span>Ordenar por</span>
              <select
                value={ordemSelecionada}
                onChange={(e) => setOrdemSelecionada(e.target.value)}
              >
                <option value="recentes">Mais recentes</option>
                <option value="antigos">Mais antigos</option>
                <option value="original">Ordem da estante</option>
              </select>
            </label>
          </div>
          <p className="estante-contagem">
            {livrosFiltrados.length} livros na estante ♡
          </p>

          <section
            className="estante-grid"
            aria-label="Livros lidos pelo clube"
          >
            {livrosFiltrados.map((livro, indice) => (
              <LivroCard
                key={livro.id || `${livro.ano}-${livro.mes}-${indice}`}
                livro={livro}
              />
            ))}
          </section>

          {livrosFiltrados.length === 0 && (
            <p className="estante-mensagem">
              Ainda não temos livros para mostrar aqui.
            </p>
          )}
        </>
      )}
    </main>
  )
}

export default NossaEstante
