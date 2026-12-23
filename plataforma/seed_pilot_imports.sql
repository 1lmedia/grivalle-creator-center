-- Grivalle Creator Platform · seed_pilot_imports.sql
-- As 10 criadoras do piloto, extraidas do CRM Grivalle em
-- 2026-12-22 (campos permitidos, sem CPF e sem notas internas).
-- Rodar depois de migration_pilot_import.sql, uma vez.
-- Idempotente: on conflict atualiza os dados do staging.

insert into public.pilot_imports (
  whatsapp, crm_code, crm_id, name, tiktok_handle, instagram_handle, product_focus, contact_email, ship_name, ship_cep, ship_street, ship_number, ship_complement, ship_district, ship_city, ship_state, gmv_historic_raw, gmv_30d, first_post_date, last_post_date, sample_product, sample_status, sample_tracking, sample_ship_date, segment
) values
  ('557191777385', 'C0422', 422, 'Eduardo Abravanel', 'eduardoabravanel13', null, 'MAGM7', null, null, null, null, null, null, null, null, null, 0, 8646.96, '2026-11-06', '2026-12-12', null, 'NONE', null, null, 'SELLER'),
  ('5545999105955', 'C0019', 19, 'Aline Lidório', 'alineindicaofc', 'alinelidoriooo', 'CREATINA', 'contatopreserve2022@gmail.com', 'Aline Lidorio', '85854130', 'Rua Metais', '69', 'Rua Metais', 'Porto Meira', 'Foz do Iguacu', 'PR', 647500, 4568.28, '2026-10-28', '2026-11-23', 'CREATINA', 'DELIVERED', 'AP642698385BR', '2026-10-22', 'SELLER'),
  ('5517981838765', 'C0223', 223, 'Cintia Thies', 'cintia.thies', 'cintia.thies', 'CREATINA', null, 'Cintia Thies', '14021656', 'Rua Cezário Gonçalves', '150', 'Aparentemente 603', 'Jardim Botânico', 'Ribeirao Preto', 'SP', 0, 1126.7, '2026-11-19', '2026-12-15', 'CREATINA', 'SHIPPED', 'AP721323178BR', '2026-11-10', 'SELLER'),
  ('5551992394446', 'C0309', 309, 'Leonel Indica', 'leonelindica', 'leonel_home_shop', 'MAGM7', null, 'Fabiano Leonel', '92025840', 'Avenida Açucena', '2999', 'Ap 201 Bloco 03', 'Estância Velha', 'Canoas', 'RS', 0, 0, '2026-12-14', '2026-12-15', 'MAGM7', 'SHIPPED', 'AP860735584BR', '2026-12-07', 'POSTER'),
  ('5511952164721', 'C0412', 412, 'Monica Leite', 'monica.leite.oficial', null, 'MAGM7', null, 'monica leite', '06401000', 'Rua Campos Sales', '478', 'AP 01', 'Centro', 'Barueri', 'SP', 0, 57.91, '2026-12-09', '2026-12-17', 'MAGM7', 'SHIPPED', 'AP881425217BR', '2026-12-10', 'POSTER'),
  ('5511981123808', 'C0207', 207, 'Viviane Lucena', 'vivianelucena12', null, 'CREATINA', null, 'Viviane Lucena', '05223120', 'Rua Dedalion', '576', 'apt 608A', 'Jardim Adelfiore', 'Sao Paulo', 'SP', 0, 89, '2026-11-12', '2026-12-17', 'MAGM7', 'SHIPPED', 'AP742978105BR', '2026-11-13', 'POSTER'),
  ('559484010964', null, 146, 'Kammylla', 'kammyllareis', null, 'CREATINA', null, null, null, null, null, null, null, null, null, 0, 0, '2026-12-17', '2026-12-17', null, 'NONE', null, null, 'POSTER'),
  ('556798172388', 'C0023', 23, 'Mary Albrecht', 'amaryalbrecht', null, 'CREATINA', null, 'Angela Maria albrecht', '79400000', 'Rua das rosas, bairro senhor divino', '70', 'portão fechado vermelho', 'Senhor divino', 'Coxim', 'MS', 393900, 344.18, '2026-11-04', '2026-11-05', 'CREATINA', 'DELIVERED', 'AP645844269BR', '2026-10-22', 'DORMANT'),
  ('5516991484939', 'C0116', 116, 'Vanessa', 'nessasil_', null, 'CREATINA', null, 'Vanessa Da Silva', '15902192', 'Rua Gertrudes Florinda de Castro', '24', 'Casa', 'Conjunto Residencial Ipiranga', 'Taquaritinga', 'SP', 538200, 540.91, '2026-11-03', '2026-12-02', 'CREATINA', 'DELIVERED', 'AP674166600BR', '2026-10-29', 'DORMANT'),
  ('556299151200', 'C0039', 39, 'Fernanda Melo', 'fernandamelop0', null, 'CREATINA', null, 'Fernanda Melo', '74685350', 'Avenida Itaberaí', '758', 'Q.21 l.08', 'Vila Jardim São Judas Tadeu', 'Goiania', 'GO', 448300, 170.37, '2026-11-05', '2026-12-03', 'CREATINA', 'DELIVERED', 'AP645844286BR', '2026-10-22', 'DORMANT')
on conflict (whatsapp) do update set
  crm_code = excluded.crm_code,
  crm_id = excluded.crm_id,
  name = excluded.name,
  tiktok_handle = excluded.tiktok_handle,
  instagram_handle = excluded.instagram_handle,
  product_focus = excluded.product_focus,
  contact_email = excluded.contact_email,
  ship_name = excluded.ship_name,
  ship_cep = excluded.ship_cep,
  ship_street = excluded.ship_street,
  ship_number = excluded.ship_number,
  ship_complement = excluded.ship_complement,
  ship_district = excluded.ship_district,
  ship_city = excluded.ship_city,
  ship_state = excluded.ship_state,
  gmv_historic_raw = excluded.gmv_historic_raw,
  gmv_30d = excluded.gmv_30d,
  first_post_date = excluded.first_post_date,
  last_post_date = excluded.last_post_date,
  sample_product = excluded.sample_product,
  sample_status = excluded.sample_status,
  sample_tracking = excluded.sample_tracking,
  sample_ship_date = excluded.sample_ship_date,
  segment = excluded.segment,
  segment = excluded.segment;
