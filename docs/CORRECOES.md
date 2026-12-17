# Correções e totais por período

A V5 cria um diário de correções e vínculos de substituição, protegidos contra UPDATE e DELETE. Os documentos originais continuam sendo a origem das informações. As consultas de resultado e caixa usam eventos positivos originais e eventos negativos na data do cancelamento. O estoque usa movimentos originais e seus inversos, vinculados por correction_stock.

O título conserva seu valor original. A posição corrente fica zerada após cancelar o documento, e pagamentos estornados deixam de baixar o saldo. As consultas históricas consideram somente ajustes e baixas anteriores ao fim solicitado. O catálogo, extrato, financeiro, fechamento, CSV e dashboards usam essas posições.

Cada correção é uma transação reativa sob business_guard, com a mesma política de idempotência dos outros comandos. O dia atual deve estar aberto e ainda não pode ter chegado às 23h59 em America/Bahia. Repetições idempotentes de operações já concluídas retornam o ID anterior.

## Dependências

Cancelar uma compra, venda ou despesa estorna os valores já pagos automaticamente na mesma transação. A V6 registra cada parcela estornada em allocation_reversals, vinculada à correção. Em pagamentos compartilhados, as alocações de outros documentos permanecem pagas. Cancelar o pagamento separadamente estorna somente as parcelas ainda ativas.

O cancelamento direto continua verificando as dependências do lote. Uma compra com saídas ativas não pode ser cancelada, inclusive quando sua última edição foi posterior às saídas.

### Edição de compras e vendas

Uma edição substitui o documento na data da correção dentro de uma única transação. A venda libera suas quantidades antes de consumir os lotes escolhidos. A compra mantém o identificador interno e a data de recebimento de cada lote mantido, vinculando-o ao novo documento. O novo peso com ganho deve cobrir as saídas ativas de cada lote. Um item só pode ser removido se não tiver consumo ativo.

A V22 registra diferenças de custo por movimento em lot_cost_changes. O custo é redistribuído entre saídas ativas na ordem dos movimentos, incluindo perdas e a cadeia de beneficiamentos. As consultas históricas reconhecem as diferenças na data da edição. Os snapshots existentes permanecem inalterados.

Para compras anteriores à separação por lotes, o saldo continua agrupado em Saldo anterior. A V24 conserva a posição da entrada original ao editar repetidamente. O sistema reprocessa as saídas desse saldo em ordem de lançamento e rejeita falta de peso em qualquer etapa.

O valor pago informado inclui as baixas posteriores. A parcela de cada baixa vinculada ao documento é reaplicada com o mesmo método e referência ao pagamento anterior em settlements.reapplied_from (V23). As demais parcelas de pagamentos compartilhados permanecem intactas. Um valor abaixo dessas baixas requer revisão no Financeiro.

O substituto deve ser outro registro do mesmo tipo, criado a partir do instante do cancelamento, ativo e ainda sem vínculo de substituição. O vínculo é único e permanente. Uma correção posterior do substituto forma uma cadeia auditável.

## API

Todas as rotas são autenticadas. POST exige CSRF e Idempotency-Key.

- GET /api/v1/corrections retorna o histórico paginado, pesquisável por motivo e números.
- GET /api/v1/corrections/{kind}/{id}/preview retorna original, ajustes de estoque, pagamentos, movimentos dependentes, alocações do pagamento e correção existente.
- POST /api/v1/corrections/{kind}/{id} recebe {"reason":"Motivo do registro incorreto"} e retorna {"id":123}.
- GET /api/v1/corrections/{id}/candidates pagina os substitutos elegíveis.
- POST /api/v1/corrections/{id}/replacement recebe {"sourceId":456} e retorna o ID da correção.
- POST /api/v1/corrections/{id}/replacement/new recebe os campos normais do tipo original e retorna o ID do novo lançamento. A criação e o vínculo são confirmados juntos. Se o vínculo falhar, o documento, estoque, título e pagamentos do novo registro são revertidos.

kind aceita SALE, PURCHASE, EXPENSE, PAYMENT ou LOSS. Para LOSS, o ID é o movimento original de perda.

Compras e vendas aceitam from/to inclusivos no fuso America/Bahia. As duas datas são opcionais em conjunto. Sem elas, permanece disponível todo o histórico. São aceitos intervalos de até dez anos. O envelope paginado inclui summary com total e quantity líquidos, gross_total, discount_amount, registered_total, reversed_total e reversed_quantity de todos os registros do filtro.

Compras e vendas mostram somente documentos ativos. A busca, os totais e a paginação usam o mesmo filtro. O histórico operacional de estoque e pagamentos oculta estornos e exibe as parcelas ativas. Em Correções é possível consultar os documentos substituídos e cancelados. Os relatórios e fechamentos mantêm os eventos na data de cada ajuste, portanto podem diferir das listas quando a correção e o documento são de períodos diferentes.

## Snapshots

A versão 3 introduziu os registros de correção; a versão 4 acrescentou os saldos iniciais e seus estornos. Novos snapshots usam schemaVersion 5, incluindo também a quantidade de caixas e o peso por caixa nos itens de compra e venda, quando informados. Incluem o diário de correções, valores originais, vínculos de estorno de estoque, estornos financeiros e substituições. Posições de títulos excluem informações de cancelamentos futuros em relação à data final. Snapshots anteriores conservam seus bytes e hash e seguem legíveis na interface.

## Verificação

Test-Corrections.ps1 cria um MySQL novo de teste e executa CorrectionDatabaseTest com um relógio controlado. O teste cobre os cinco tipos, dias fechados, idempotência, concorrência, pagamentos distribuídos entre contas, produtos inativos, dependências, falha após o primeiro item e restauração integral da transação. Também confere totais por período e posições históricas.

tests/corrections.browser.mjs usa a aplicação isolada das portas 18080/15173. Valida prévia, motivo, confirmação, cancelamento, substituto, origem, histórico, proteção CSRF e layout móvel.
