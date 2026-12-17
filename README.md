# Maré — Gestão do camarão

Aplicação para uma empresa e um estoque: compras com fornecedor opcional, vendas por quilo, fiado, recebimentos parciais, despesas, perdas, pendências no painel e fechamento com snapshot imutável. Interface em português, adaptada a computador e celular.

## Executar com Docker Desktop

Pré-requisitos: Docker Desktop com motor Linux e Docker Compose 2.24.4 ou superior. Não é necessário instalar Java, Maven, Node ou MySQL no Windows para esta opção.

Na pasta do projeto, execute no PowerShell:

```powershell
./scripts/Initialize-Local.ps1
./scripts/Start-Local.ps1
```

Ou, depois de inicializar `.env`:

```powershell
docker compose up -d --build
```

Acesse **http://localhost:5173**. Consulte `APP_ADMIN_USERNAME` e `APP_ADMIN_PASSWORD` no arquivo `.env` para entrar. As credenciais são geradas aleatoriamente e não devem ser versionadas. Não existe senha padrão embutida no código.

Após o primeiro início, a senha passa a ser mantida no banco. Em **Perfil**, no rodapé da barra lateral, use a senha atual para definir uma nova. A alteração permanece após reiniciar o servidor e encerra os acessos anteriores. `APP_ADMIN_PASSWORD` serve para inicializar a conta; alterações posteriores devem ser feitas pelo Perfil ou pela recuperação. Alterar `APP_ADMIN_USERNAME` e reiniciar atualiza o nome do único usuário, preservando a senha do banco.

Para recuperar o acesso, configure `FALLBACK_MAIL`, `APP_PUBLIC_URL`, `SMTP_HOST`, `SMTP_PORT`, `SMTP_USERNAME`, `SMTP_PASSWORD` e `MAIL_FROM`. O link enviado pelo botão **Esqueci minha senha** vale por 30 minutos e só pode ser usado uma vez. O envio real aguarda credenciais SMTP e remetente válidos. Para Resend, use `smtp.resend.com`, porta `465`, usuário `resend`, a chave API como senha e um remetente do domínio verificado, com `SMTP_SSL=true`. [Configuração oficial](https://resend.com/changelog/smtp-service).

O MySQL fica em um volume próprio, sem porta pública na configuração padrão. Front-end e API são publicados apenas em `127.0.0.1`. A primeira construção baixa as imagens e dependências e pode levar alguns minutos. Para verificar:

```powershell
docker compose ps
docker compose logs --tail 100 backend
```

Para parar sem apagar o banco:

```powershell
./scripts/Stop-Local.ps1
```

**Não use `docker compose down -v` no ambiente com dados reais:** essa opção apaga os volumes. O volume persistente não substitui backup; antes de uso real, configurar backup e testar restauração.

## Primeiro uso

1. Cadastre um cliente. O fornecedor é opcional nas compras.
2. Em Produtos, ajuste o preço sugerido do Camarão ou cadastre outro produto.
3. Registre uma compra em Compras. Confirmar significa que os quilos foram recebidos.
4. Registre uma venda e, se necessário, informe **Desconto (R$)**. A tela mostra subtotal e total após o desconto. Confirmar significa que houve entrega e baixa do estoque.
5. Escolha receber tudo, uma parte ou vender fiado.
6. Em Financeiro → A receber, registre os pagamentos posteriores; também é possível pelo extrato do cliente.
7. Registre despesas operacionais e perdas de produto.
8. Consulte Fechamento por período e exporte CSV ou imprima.
9. O dia fecha automaticamente às **23h59, no horário da Bahia**. Para encerrar antes, use **Fechar dia de hoje**. Para outras datas, escolha o intervalo e use **Fechar intervalo selecionado**. No fechamento manual, confira os dados e confirme o bloqueio. Para liberar o dia novamente, use **Reabrir período** na lista de fechamentos.

O painel apresenta os totais de **Vendas a receber** e **Compras a pagar**, além de até cinco pendências por categoria. Compras a pagar não incluem despesas operacionais. Compras sem fornecedor são identificadas pelo número da compra, inclusive no financeiro.

## Dashboards

Em **Resultados → Dashboards**, escolha um período para consultar vendas, resultado, caixa e volume em kg. A pizza mostra quanto dos documentos emitidos no período já estava pago na data final. Os saldos a receber e a pagar incluem também documentos anteriores. Cada gráfico oferece **Ver tabela** com os valores exatos.

## Desconto na venda

O desconto é um valor em reais por documento, de zero até o subtotal dos itens. O total líquido determina a receita, a cobrança e o valor recebido; o custo dos quilos vendidos permanece preservado. Exemplo: subtotal de R$ 500, desconto de R$ 50 e entrada de R$ 200 geram uma venda líquida de R$ 450 e dívida de R$ 250.

Desconto de 100% confirma a saída e registra seu custo sem criar cobrança ou recebimento de valor zero. Desconto acima do subtotal, negativo ou com frações de centavo é rejeitado. Em **Compras**, o desconto é abatido do subtotal pago e os valores informados na aba **Despesas de Compra** são somados ao mesmo documento. Cada despesa pode ser fixa ou calculada por quilo, usando o peso comprado de todos os itens. O custo no estoque é distribuído proporcionalmente ao subtotal dos itens, com a quantidade recebida incluindo o ganho por caixa.

Os relatórios e novos snapshots mostram subtotal das vendas, descontos e receita líquida. Vendas antigas mantêm seus totais com desconto zero; snapshots já fechados preservam seus bytes e hash originais.

## Paginação e busca

Clientes, fornecedores, produtos, compras, vendas, despesas, movimentos, contas, pagamentos e fechamentos possuem busca no servidor e controles de primeira/anterior/próxima/última página. É possível escolher 10, 20, 50 ou 100 registros por página. A busca ou mudança de tamanho retorna à primeira página. Não há corte no total de registros acessíveis.

Os seletores de cliente, fornecedor e produto dos formulários também permitem pesquisar e navegar por páginas. Os saldos do extrato e os indicadores consideram todos os registros correspondentes, independentemente da página visível. O painel mantém suas prévias de cinco pendências e produtos, com acesso às listas completas.

A tela dos snapshots pagina os registros preservados para leitura; o download CSV continua completo. O estoque do relatório é paginado na tela e integral na impressão.

## Fechamento e snapshots

- Todos os dias, às **23h59 (America/Bahia)**, o servidor bloqueia novos lançamentos e preserva um snapshot identificado por **Sistema (automático)**, sem depender de navegador aberto ou comando do usuário. À meia-noite, o novo dia fica disponível.
- O serviço precisa estar em execução para fechar no horário. Se estiver desligado, os dias pendentes desde a ativação da automação são recuperados ao reiniciar, inclusive dias sem movimento. A captura registra o horário real da recuperação. Fechamentos manuais existentes são preservados e não são duplicados.
- O fechamento preserva intervalo, responsável, data/hora, fuso America/Bahia, observação, indicadores, estoque e registros detalhados: documentos, itens, movimentos, pagamentos, alocações e contas.
- Todas as compras, vendas, despesas, perdas, recebimentos e pagamentos nas datas fechadas ficam bloqueados, inclusive por requisições diretas à API ou outros acessos à mesma empresa.
- O fechamento e os lançamentos compartilham um bloqueio transacional. Uma operação concorrente entra inteira no snapshot se confirmar antes; se chegar depois, é recusada. O próximo dia fora do intervalo fechado fica aberto automaticamente.
- Datas futuras e intervalos sobrepostos são rejeitados. Não existe edição, exclusão ou reabertura de fechamentos. Triggers rejeitam UPDATE/DELETE no MySQL.
- **Fechamentos preservados** permite visualizar os registros e baixar o CSV completo do registro preservado. A reabertura preserva o snapshot original e registra o responsável, a data e o motivo. O fechamento automático pula os períodos reabertos, que podem ser fechados novamente pelo usuário. Os lançamentos continuam sendo registrados na data do dia.
- Cadastros podem ser mantidos após o fechamento; isso não altera os registros preservados. O bloqueio é sobre lançamentos financeiros e de estoque.
- O snapshot é um registro interno de conferência e arquivo. Não é emissão de nota fiscal, assinatura digital ou carimbo de tempo certificado. Preserve backups e o arquivo original com seu hash.

O Compose habilita `log_bin_trust_function_creators=1` no MySQL do projeto para o Flyway criar os triggers sem conceder SUPER à aplicação. Um MySQL externo precisa permitir a criação desses triggers ao usuário de migração.

Para testar especificamente a automação com relógio controlado, Java 21, Maven e Docker Desktop, execute `./scripts/Test-AutomaticClosing.ps1`. O script cria um MySQL de teste novo na porta 13307, simula o horário de corte, recuperação e concorrência, encerra os contêineres e preserva o volume de teste. Ele não usa a base operacional. O teste é optativo e fica desabilitado no build normal; a automação do sistema fica habilitada por padrão.

## Correção de lançamentos

Na lista de compras, vendas, despesas, pagamentos ou perdas, localize o registro e clique em **Cancelar**. A mesma janela mostra os efeitos, o valor do estorno automático e o campo de motivo. Clique em **Confirmar cancelamento** para concluir. O ajuste entra na data atual, que precisa estar aberta.

Em **Compras** e **Vendas**, use **Editar** no histórico para abrir o formulário com os dados do lançamento. Ao salvar, o sistema estorna o original e vincula a versão corrigida, com data do dia aberto. Fechamentos já preservados mantêm seu conteúdo. Vendas podem ser editadas após outras saídas. Cada lote deve permanecer com saldo suficiente. Alterar uma compra recalcula os custos das vendas, perdas e beneficiamentos vinculados. O pagamento informado inclui as baixas posteriores, que são reaplicadas automaticamente.

Cancelar uma compra, venda ou despesa estorna automaticamente os valores já pagos ou recebidos e cancela o saldo pendente. Se um pagamento abranger outras contas, somente a parte do documento cancelado é estornada. O histórico financeiro mostra apenas os valores ainda ativos. Quando houver movimentos de estoque posteriores, a janela ainda orienta a sequência necessária para preservar o custo médio.

Para registrar os dados corretos depois de cancelar, clique em **Registrar dados corretos**. O formulário abre na tela de origem e o vínculo é feito automaticamente ao salvar. Para pagamentos, selecione a conta no Financeiro. A criação e o vínculo são confirmados juntos. Em **Resultados → Correções**, consulte o histórico e retome esse fluxo pelo botão **Ver cancelamento**. Esta versão trata erros de registro; devoluções reais de mercadoria e reembolsos ainda exigem um fluxo próprio.

O histórico de **Vendas** mostra a condição original junto ao cliente. **À vista** significa que a venda foi paga integralmente no lançamento. **A prazo** inclui o fiado com ou sem entrada, mesmo depois da quitação. Uma venda com desconto integral aparece como **Sem cobrança**. A coluna **Situação** mostra o saldo atual.

Use **Ver itens** no histórico, em **Pendências Financeiras**, em **Financeiro → A receber** ou no **Extrato** do cliente para conferir produtos, lotes, quantidades, preços, desconto, total recebido e saldo pendente. Dívidas importadas pelo saldo inicial não têm itens vinculados.

Em **Compras** e **Vendas**, selecione o período para ver valores e quilos de todas as páginas e do filtro de busca. Os cartões e o histórico mostram somente lançamentos ativos. Os fechamentos e dashboards contabilizam os ajustes na data da correção. O dashboard também apresenta **Compras no período**, em reais e kg.

O teste optativo `./scripts/Test-Corrections.ps1` usa Java 21, Maven e um MySQL isolado na porta 13307 para conferir correções, períodos históricos, pagamentos, concorrência e rollback. O volume de teste é preservado ao encerrar.

## Stack e estrutura

- Java 21, Spring Boot 3.5.16, WebFlux, Spring Data R2DBC e MySQL 8.4/InnoDB.
- Flyway 11.20.3 via JDBC somente na inicialização. Requisições usam R2DBC e transações reativas.
- React 19, TypeScript e Vite 8. Componentes próprios em HTML/CSS, com foco, contraste, formulários semânticos e navegação móvel.
- Sessão no servidor, cookie HttpOnly/SameSite, CSRF obrigatório e senha BCrypt. Nenhuma senha ou token de sessão é salvo no localStorage.
- Nginx serve o front-end e encaminha `/api` ao back-end, mantendo a mesma origem.

```text
backend/src/main/java/br/com/camarao/
  auth/       autenticação e sessão
  catalog/    clientes, fornecedores e produtos
  trade/      compras e vendas
  stock/      custo médio, movimentos e perdas
  finance/    obrigações, recebimentos e pagamentos
  report/     resultado e posições históricas
  closing/    bloqueio de períodos, snapshots e integridade
  shared/     SQL, validações, erros e idempotência
backend/src/main/resources/db/migration/  migrações versionadas
frontend/src/                            telas e componentes
scripts/                                 inicialização e testes
docs/                                    arquitetura, API e validação
```

## Desenvolvimento fora dos containers

Requer JDK 21 e Node 22.12 ou superior. O Node 20.13.1 detectado inicialmente nesta máquina não atende à versão escolhida do Vite. O ambiente Docker evita precisar atualizar a instalação global.

Configure `JAVA_HOME` para o JDK 21 no terminal de desenvolvimento. Não é necessário instalar Maven: o projeto inclui Maven Wrapper.

```powershell
docker compose -f compose.yaml -f compose.dev.yaml up -d mysql
```

Na pasta `backend`, defina as variáveis de ambiente a partir de `.env` (sem imprimir as senhas), e execute:

```powershell
$env:DB_HOST='localhost'
$env:DB_PORT='3307'
$env:DB_NAME='camarao'
$env:DB_USER='camarao'
# Defina DB_PASSWORD e APP_ADMIN_PASSWORD com os valores de .env.
./mvnw.cmd spring-boot:run
```

Na pasta `frontend`:

```powershell
npm ci
npm run dev
```

O Vite encaminha `/api` para `localhost:8080`. Ao alternar para a execução completa em Docker, pare o Java e o Vite locais para liberar as portas.

## Testes

Testes de cálculo do back-end:

```powershell
cd backend
./mvnw.cmd verify
```

Build do front-end:

```powershell
cd frontend
npm ci
npm run build
```

Teste de integração HTTP/MySQL em projeto Docker separado:

```powershell
$testProject="camarao-gestao-test-$(Get-Date -Format yyyyMMddHHmmss)"
docker compose -p $testProject -f compose.yaml -f compose.test.yaml up -d --build
# Aguarde o back-end iniciar; consulte os logs se necessário.
node scripts/integration.mjs
# Opcional: execute tests/browser.mjs agora, antes de fechar o dia.
node scripts/discount-pagination-integration.mjs
# Opcional: execute tests/discount-pagination.browser.mjs após a massa acima.
node scripts/closing-integration.mjs
# Opcional: execute tests/closing.browser.mjs após fechar o dia.
docker compose -p $testProject -f compose.yaml -f compose.test.yaml down
```

O teste exige Node 22 e um **banco de teste novo**, sem lançamentos anteriores: ele valida totais exatos e cria dados fictícios. Usa `localhost:18080`, banco `camarao_test` e volume próprio do projeto de teste. O nome com data e hora permite repetir com uma base nova. Não aponte o teste para a base operacional. Não há limpeza automática de volume.

Teste de navegador no Windows com Microsoft Edge instalado, após o teste HTTP e com os containers de teste ainda em execução:

```powershell
cd tests
npm ci
node browser.mjs
# Após scripts/discount-pagination-integration.mjs e antes de fechar o dia:
node discount-pagination.browser.mjs
# Após executar scripts/closing-integration.mjs:
node closing.browser.mjs
```

O navegador de teste é separado do seu perfil pessoal. O primeiro teste valida cadastros, compras com/sem fornecedor, pendências, venda parcial, recebimento e nove telas em 390px. O segundo valida o fechamento pela interface, leitura/download do snapshot e bloqueio visual dos lançamentos. As capturas são salvas localmente em `docs/previews/`, usam exclusivamente dados fictícios e não são versionadas.

## Saldo inicial e resumo de mês/ano

Em **Saldo inicial**, traga estoque com custo, dinheiro e contas antigas de suas planilhas antes do primeiro lançamento. A conferência não gera compras, vendas ou lucro fictício. Em **Fechamento**, use **Exportar resumo CSV**: uma linha por mês ou um consolidado de todo o período, sem juntar snapshots diários. Veja [regras e exemplos](docs/SALDOS_E_EXPORTACAO.md).

O saldo inicial é opcional: use o **X** no lembrete da Visão geral ou na tela da implantação para continuar com os saldos em zero. A escolha fica salva e o menu permite configurar depois, enquanto ainda não houver lançamentos.

Depois do primeiro lançamento operacional, **Saldo inicial** desaparece do menu e dos lembretes. Os dados já confirmados continuam preservados nos fechamentos.

Compras, vendas, perdas e implantação aceitam **caixas**, com peso padrão de 15 kg ajustável por produto ou no lançamento. O estoque mostra caixas completas e quilos restantes. Preços, custos e relatórios continuam em kg; o histórico de compras e vendas preserva o peso usado em cada caixa. Veja [Quilos e caixas](docs/CAIXAS.md).

## Limites desta entrega

O **Perfil** oferece **Limpar dados operacionais** em homologação e, temporariamente, em produção. Exige digitar `LIMPAR OPERACAO`. Preserva os cadastros de clientes e fornecedores. Apaga os demais dados operacionais e agendamentos mensais, inclusive snapshots e bloqueios de fechamentos; mantém usuário/senha, conta financeira e configurações de infraestrutura, e recria Camarão com estoque zero. O fechamento automático continua ativo para os próximos testes. O reset não é executado ao iniciar ou atualizar o ambiente.

O reset exige uma única instância de backend. Durante a execução, novas requisições são recusadas temporariamente e o fechamento automático aguarda o bloqueio operacional. A conexão administrativa usa TRUNCATE sem alterar as proteções de imutabilidade do banco. Essa limpeza é destrutiva e não transacional: se houver interrupção, repita o reset para concluir. Não usar esse mecanismo como correção de lançamentos reais.

O código do produto é gerado automaticamente, sem campo para preencher: Camarão recebe `CAM-001`, `CAM-002` e assim por diante, considerando os códigos já cadastrados. Renomear o produto preserva seu identificador.

A tela de entrada oferece **Lembrar meu login por 30 dias**, desmarcada por padrão. Em um dispositivo pessoal, permite voltar ao sistema sem digitar a senha, inclusive após reiniciar o navegador ou o backend. **Sair do sistema** revoga esse acesso no dispositivo; trocar ou redefinir a senha invalida todos os acessos antigos. Em produção, configure `APP_PUBLIC_URL` com HTTPS para que o cookie persistente seja Secure. A migração V8 guarda somente hashes dos tokens no MySQL.

As correções da auditoria adicionam limite de 20 tentativas de login por origem e minuto, com contagem persistida no MySQL (V9) e resposta 429. Clientes, fornecedores e produtos exigem `Idempotency-Key` na criação, assim como os lançamentos. Itens ou alocações nulos são rejeitados antes da gravação. Quantidades abaixo de 0,01 kg aparecem em gramas: 0,001 kg é exibido como **1 g**, preservando a apresentação usual em kg para os demais valores. Veja os contratos e os cuidados com proxy em [API](docs/API.md).

- Um administrador configurado por ambiente; cadastro de usuários e permissões distintas ainda pendente.
- Uma conta financeira operacional, com implantação de saldos iniciais antes da primeira operação. Aportes, retiradas, transferências posteriores e conciliação bancária ainda não têm módulo próprio.
- Datas operacionais são as do registro, em UTC, com relatório por dia no fuso America/Bahia; sem lançamentos retroativos nesta versão.
- Sem rascunhos, pedidos futuros, reserva, devoluções reais, juros, crédito antecipado, emissão fiscal ou integração de pagamento.
- Sem reabertura de períodos fechados; correções futuras precisarão de ajustes auditados que preservem os snapshots existentes.
- Cada compra identifica uma entrega, com saldo, custo e preço sugerido por produto. Em Vendas, use **Repetir lote** para informar quilos e caixas em linhas separadas. Cada linha tem seu próprio preço por kg e o sistema valida a soma dos pesos de cada lote. Beneficiamentos e perdas também baixam o lote escolhido. Em Estoque, **Ver lotes** permite consultar entregas disponíveis ou esgotadas. A atualização identifica o estoque existente como **Saldo anterior**.
- Sem controle de validade. O custo considera os totais arredondados dos itens comprados. Registre despesas operacionais separadamente, evitando contar um mesmo gasto duas vezes.
- Ambiente de desenvolvimento local. Acesso por celular físico em rede e publicação exigem configuração de rede, HTTPS, cookies Secure e revisão operacional; não basta expor o MySQL.

Veja [Saldo inicial e exportação compacta](docs/SALDOS_E_EXPORTACAO.md), [Arquitetura](docs/ARQUITETURA.md), [API](docs/API.md) e [Validação](docs/VALIDACAO.md).


### Despesas fixas mensais

Em **Despesas → Despesas fixas**, cadastre o valor mensal e o primeiro vencimento. No vencimento, o sistema registra a despesa no resultado e cria uma conta a pagar. Registre o pagamento no Financeiro quando o dinheiro sair. Um agendamento iniciado no dia 31 usa o último dia dos meses mais curtos e volta ao dia 31 quando disponível.

Após uma interrupção ou um fechamento antecipado, as mensalidades pendentes entram no próximo dia aberto, com seus vencimentos originais. Encerrar um agendamento interrompe novas emissões e preserva as mensalidades já lançadas. O cancelamento de uma mensalidade corrige apenas aquele lançamento.

Na atualização para V15, a consulta de despesas classifica todos os registros anteriores como variáveis. A migração acrescenta duas tabelas e uma visão ao MySQL. Antes de atualizar uma instância em uso, faça um backup e confirme sua restauração em um banco separado.
