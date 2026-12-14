# SPC Brasil — referência

Fonte: `Modelos/Manuais_WebService_Integração_SPCBRASIL_v4.4/`

## Informações importantes

1. Senha WebService ≠ senha WEB — criar senha específica WS.
2. Registro via REST ainda não disponível no pacote (só consulta REST); registro = SOAP.
3. Operador homolog: chamado pela entidade/CDL via Salesforce.
4. Operador produção: a própria entidade libera.

## URLs SOAP (futuro / legado)

**Homolog**

- Consultas: `https://treinamento.spcbrasil.com.br/spc/remoting/ws/consulta/consultaWebService?wsdl`
- Inclusão/exclusão: `https://treinamento.spcbrasil.com.br/spc/remoting/ws/insumo/spc/spcWebService?wsdl`

**Produção**

- Consultas: `https://api.spcbrasil.com.br/spc/remoting/ws/consulta/consultaWebService?wsdl`
- Inclusão/exclusão: `https://api.spcbrasil.com.br/spc/remoting/ws/insumo/spc/spcWebService?wsdl`

## URLs REST (v1)

- Homolog: `https://treinamento.spcbrasil.com.br/spcconsulta/recurso/consulta/padrao`
- Prod: `https://api.spcbrasil.com.br/spcconsulta/recurso/consulta/padrao`

## Request / response (resumo)

Request PF:

```json
{
  "codigoProduto": "325",
  "tipoConsumidor": "F",
  "documentoConsumidor": "11111111111",
  "codigoInsumoOpcional": [5180, 5195]
}
```

Request PJ: `tipoConsumidor: "J"`, CNPJ em `documentoConsumidor`.

Retorno relevante para resumo (caminho típico):

- `result.return_object.resultado.protocolo` → `numero`, `digito`, `protocoloFormatado`
- PF: `...consumidor.consumidorPessoaFisica.nome` (+ `cpf.numero`)
- PJ: `...consumidor.consumidorPessoaJuridica` (razão / CNPJ conforme produto)

Payloads de exemplo são enormes — não versionar cópias no código; usar fixtures mínimas nos testes.

## Produtos (amostra da tabela 2026)

| Código | Nome |
|--------|------|
| 323 | Novo SPC Mix Mais |
| 325 | Novo SPC Maxi |
| 168 | Pefin Serasa |
| 89 | SPC Busca |
| 331 | SPC Localiza PF |
| 332 | SPC Localiza PJ |
| 8 | SPC Top Jurídico |
| 4 | Só Cheque |

Lista completa de parâmetros/insumos: `REST/Produtos/Todos produtos detalhado - Produção.txt` e SOAP equivalente.

Preços de **associado por plano** estão em `Modelos/TABELA ATUALIZADO 2026 - NOVOS.xlsx` (futuro portal). Balcão usa catálogo próprio.

Reajuste comunicado: **6,57%** a partir de **26/12/2026** (consultas/registros/demais; cartas físicas excluídas). Aplicação = edição de tabela, não job automático na v1.

## Erros WS

Arquivo: `SOAP/CODIGOS DE ERRO DO SISTEMA WS.txt` (muito extenso). Exemplos úteis:

- `CN_INT005.E2.3` — Operador e Senha invalidos
- `CN_INT005.E4` — Operador nao possui acesso ao produto
- `CN_INT005.E8.2` — CPF/CNPJ invalido
- `CN_INT005.E8.3` / `.E8.4` — produto só CPF / só CNPJ

Mapear códigos conhecidos para mensagens amigáveis no admin; demais → mensagem genérica + log sanitizado.

## SoapUI / Postman

- `REST/Projeto via Postman/Chamadas REST Postman.postman_collection.json`
- `SOAP/Projetos via SoapUI/Consulta-*-soapui-project.xml`

## Extensão negativação (não v1)

PDFs e XMLs em `SOAP/Registro/`. Só documentar; implementar em spec futura.
