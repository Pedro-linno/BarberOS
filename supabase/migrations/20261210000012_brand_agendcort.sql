-- Nova marca: AgendCort (cor âmbar da logo).
alter table public.public_profiles alter column accent_color set default '#F9A21B';
update public.public_profiles set accent_color = '#F9A21B' where upper(accent_color) = '#C39A70';
update public.notifications set title = 'Bem-vindo ao AgendCort' where title = 'Bem-vindo ao Barber OS';
