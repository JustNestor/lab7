Команда:


Таблиця:

Шлях | Методи | Формат запиту / тіла | Формат відповіді та коди стану | Обґрунтування

/inventory | GET, POST (HEAD для GET) | GET: без тіла. POST: multipart/form-data з полями name, description і необов'язковим photo | GET: 200 OK, JSON-масив об'єктів { id, name, description, photoUrl }. POST: 201 Created, заголовок Location: /inventory/{id}, об'єкт речі у форматі application/json або text/html залежно від Accept. Помилки: 400, 405, 415, 500 | Множина /inventory позначає колекцію ресурсів. GET читає дані, POST створює новий запис і повертає 201 з Location

/inventory/{id} | GET, PATCH, DELETE (HEAD для GET) | GET і DELETE: без тіла. PATCH: application/json з необов'язковими полями name і description, ліміт тіла 10 kb | GET і PATCH: 200 OK, JSON-об'єкт речі. DELETE: 204 No Content, порожнє тіло. Помилки: 400, 404, 405, 500 | {id} вказує на конкретний запис у колекції. PATCH змінює лише передані поля, решта береться з поточного запису. DELETE видаляє запис і його файл фото та повертає 204

/inventory/{id}/photo | GET, PUT (HEAD для GET) | GET: без тіла. PUT: multipart/form-data з полем photo, до 5 MB, дозволені JPEG, PNG, GIF, WEBP | GET: 200 OK, бінарний файл зображення через res.sendFile. PUT: 200 OK, оновлений JSON-об'єкт речі. Помилки: 400, 404, 405, 415, 500 | Фото винесено на окремий шлях, бо це файл, а не поле JSON. PUT замінює поточне фото, а старий файл видаляється після оновлення

/search | GET (HEAD) | Query-параметри: id (обов'язковий) і includePhoto (значення on для включення photoUrl) | 200 OK, об'єкт речі у форматі json або html залежно від Accept. Якщо includePhoto не дорівнює on, поле photoUrl прибирається. Помилки: 400, 404, 405, 500 | Пошук за query-параметрами на відміну від /inventory/{id}. Прапорець визначає, чи додавати у відповідь photoUrl

/RegisterForm.html, /SearchForm.html | GET (HEAD) | Без тіла | 200 OK, HTML-сторінка форми через res.sendFile. Помилки: 404, 405, 500 | Окремі маршрути віддають готові HTML-форми для реєстрації та пошуку речей

/docs | GET (HEAD) | Без тіла | 200 OK, інтерактивний інтерфейс Swagger UI. Помилки: 405, 500 | Відкриває Swagger UI на основі openapi.yaml

/openapi.json | GET (HEAD) | Без тіла | 200 OK, JSON-версія openapi.yaml. Помилки: 405, 500 | Віддає схему API у форматі JSON для клієнтів, тестів і генераторів коду
