import { Link } from 'react-router-dom'

function LivroCard({ livro }) {
  // Para livros de 2026 em diante, a média real substitui a nota provisória
  // assim que existir ao menos uma avaliação. Antes disso, usa a planilha.
  const usandoMediaComunitaria =
    Number(livro.ano) >= 2026 &&
    Number(livro.totalAvaliacoes) > 0 &&
    Number.isFinite(Number(livro.avaliacaoComunitaria))

  const notaExibida = usandoMediaComunitaria
    ? Number(livro.avaliacaoComunitaria)
    : Number(livro.avaliacao)

  const temNota =
    (usandoMediaComunitaria || livro.avaliacao !== '') &&
    Number.isFinite(notaExibida) &&
    notaExibida >= 0.5 &&
    notaExibida <= 5

  // Os corações aceitam médias quebradas: arredonda apenas a representação
  // visual para o meio coração mais próximo, sem alterar a média real.
  const notaVisual = Math.round(notaExibida * 2) / 2
  const coracoesInteiros = Math.floor(notaVisual)
  const temMeioCoracao = notaVisual - coracoesInteiros === 0.5
  const coracoesVazios = 5 - coracoesInteiros - (temMeioCoracao ? 1 : 0)

  const conteudo = (
    <article
      className="livro-card"
      data-livro-id={livro.id || undefined}
    >
      <div className="livro-capa">
        {livro.capa ? (
          <img
            src={livro.capa}
            alt={`Capa do livro ${livro.titulo}`}
            onError={(evento) => {
              evento.currentTarget.style.display = 'none'
            }}
          />
        ) : (
          <span className="livro-capa-placeholder">
            📖
          </span>
        )}
      </div>

      <div className="livro-informacoes">
        <span className="livro-mes">
          {livro.mes} de {livro.ano}
        </span>

        <h2>{livro.titulo}</h2>
        <p className="livro-autor">{livro.autor}</p>

        {temNota ? (
          <p
            className="livro-avaliacao"
            aria-label={
              usandoMediaComunitaria
                ? `Média da comunidade: ${notaExibida.toLocaleString('pt-BR', {
                    minimumFractionDigits: 1,
                    maximumFractionDigits: 2
                  })} de 5`
                : `Avaliação histórica: ${notaExibida} de 5`
            }
            title={
              usandoMediaComunitaria
                ? `Média da comunidade: ${notaExibida.toLocaleString('pt-BR', {
                    minimumFractionDigits: 1,
                    maximumFractionDigits: 2
                  })} de 5 (${livro.totalAvaliacoes} ${
                    livro.totalAvaliacoes === 1 ? 'avaliação' : 'avaliações'
                  })`
                : 'Avaliação histórica/provisória do clube'
            }
          >
            {'♥'.repeat(coracoesInteiros)}
            {temMeioCoracao && (
              <span
                className="livro-meio-coracao"
                aria-hidden="true"
                style={{
                  background: 'linear-gradient(90deg, currentColor 50%, #e8cbd6 50%)',
                  color: 'transparent',
                  backgroundClip: 'text',
                  WebkitBackgroundClip: 'text'
                }}
              >
                ♥
              </span>
            )}
            <span>{'♡'.repeat(coracoesVazios)}</span>
          </p>
        ) : (
          <p className="livro-sem-nota">
            Avaliação pendente
          </p>
        )}
      </div>
    </article>
  )

  // Sem ID, mantém o card visível, mas não cria um destino inválido.
  if (!livro.id) {
    return conteudo
  }

  return (
    <Link
      to={`/livro/${encodeURIComponent(livro.id)}`}
      style={{
        display: 'block',
        color: 'inherit',
        textDecoration: 'none'
      }}
      aria-label={`Ver detalhes de ${livro.titulo}`}
    >
      {conteudo}
    </Link>
  )
}

export default LivroCard
