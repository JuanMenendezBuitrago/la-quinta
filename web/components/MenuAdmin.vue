<template>
  <!-- Pantallas anchas apaisadas: productos (agrupados por categoria) a la izquierda y personalizaciones
       a la derecha. En movil, una pestaña para cada parte. Las categorias se crean, renombran y
       reordenan (arrastrando su asa) en la propia lista de productos. -->
  <section class="menu-admin wide-layout" :data-tab="mobileTab">
    <!-- Movil y vertical: pestañas arriba, se ve una parte cada vez (en pantalla ancha, todo a la vez) -->
    <MobileTabs v-model="mobileTab" :tabs="mobileTabs" label="Partes de la carta" />
    <aside class="wide-aside">
    <!-- Personalizaciones: grupos reutilizables (p. ej. Leche) que se asignan a los productos -->
    <section class="groups-admin">
      <div class="categories-header">
        <h3>Personalizaciones</h3>
        <button class="button secondary" :disabled="groupFormOpen" @click="startCreateGroup">+ Nueva personalización</button>
      </div>
      <p class="muted">Opciones que se eligen al pedir, como el tipo de leche. Se asignan a cada producto al editarlo.</p>

      <!-- Crear o editar una personalizacion: en un modal, encima de la carta -->
      <dialog ref="groupDialog" class="group-dialog" aria-labelledby="group-dialog-title" @click.self="closeGroupForm" @close="groupFormOpen = false">
      <form v-if="groupFormShown" class="group-form" @submit.prevent="submitGroup">
        <div class="dialog-head">
          <h2 id="group-dialog-title">{{ groupForm.id ? "Editar personalización" : "Nueva personalización" }}</h2>
          <button type="button" class="close" aria-label="Cerrar" @click="closeGroupForm">×</button>
        </div>
        <label class="field">
          <span class="muted">Nombre</span>
          <input v-model="groupForm.name" type="text" required maxlength="60" placeholder="Ej. Leche" />
        </label>
        <label class="field-inline">
          <input v-model="groupForm.required" type="checkbox" role="switch" />
          <span>Obligatoria: siempre se elige una (como el tipo de leche)</span>
        </label>
        <span class="muted">Sin marcar, es opcional: se puede pedir sin ninguna (como una adición).</span>
        <div class="field">
          <span class="muted">Opciones — se elige una como máximo</span>
          <div v-for="(option, i) in groupForm.options" :key="i" class="option-row">
            <input v-model="option.name" type="text" required maxlength="60" placeholder="Ej. Avena" aria-label="Nombre de la opción" />
            <input v-model.number="option.priceDeltaCents" type="number" min="0" step="1" required aria-label="Suplemento (COP)" />
            <label class="field-inline">
              <input v-model="option.available" type="checkbox" role="switch" />
              <span class="muted">Hay</span>
            </label>
            <button class="button secondary" type="button" :disabled="groupForm.options.length === 1" @click="groupForm.options.splice(i, 1)">
              Quitar
            </button>
          </div>
          <span class="muted">Segunda columna: suplemento en COP (0 = sin recargo). Desmarca "Hay" cuando se agote.</span>
          <button class="button secondary" type="button" @click="groupForm.options.push(emptyOption())">+ Añadir opción</button>
        </div>
        <p v-if="groupFormError" class="muted" style="color: var(--danger)">{{ groupFormError }}</p>
        <div class="form-actions">
          <button class="button" type="submit" :disabled="savingGroup">{{ savingGroup ? "Guardando…" : "Guardar" }}</button>
          <button class="button secondary cancel" type="button" :disabled="savingGroup" @click="closeGroupForm"><X :size="16" :stroke-width="1.8" aria-hidden="true" /> Cancelar</button>
        </div>
      </form>
      </dialog>


      <EmptyState v-if="!groups.length" compact :icon="SlidersHorizontal" title="Todavía no hay personalizaciones" />
      <!-- Botones debajo de la descripcion (no a la derecha): las opciones necesitan todo el ancho -->
      <div v-for="group in groups" :key="group.id" class="card category-row group-row">
        <div class="item-info">
          <span class="category-name">{{ group.name }}</span>
          <span class="muted"> · {{ group.minSelect ? "obligatoria" : "opcional" }}</span>
          <p class="muted">
            <template v-for="(o, i) in group.options" :key="o.id">
              <span v-if="i"> · </span>
              <span :class="{ 'option-out': !o.available }">{{ o.name }}{{ o.priceDeltaCents ? ` +${formatPrice(o.priceDeltaCents)}` : "" }}{{ o.available ? "" : " (agotada)" }}</span>
            </template>
          </p>
          <p class="muted">{{ productsUsing(group.id) }}</p>
          <p v-if="productsWithoutDefault(group).length" class="muted" style="color: var(--danger)">
            Sin opción normal: {{ productsWithoutDefault(group).join(", ") }}. Elígela al editar cada producto.
          </p>
          <p v-if="groupDeleteError === group.id" class="muted" style="color: var(--danger)">No se pudo borrar</p>
        </div>
        <div v-if="pendingGroupDeleteId === group.id" class="category-actions">
          <span class="muted">¿Borrar? Se quitará de los productos</span>
          <button class="button secondary delete" type="button" @click="confirmRemoveGroup(group)"><Trash2 :size="16" :stroke-width="1.8" aria-hidden="true" /> Sí</button>
          <button class="button secondary" type="button" @click="pendingGroupDeleteId = ''">No</button>
        </div>
        <div v-else class="category-actions">
          <button class="button secondary" type="button" :disabled="groupFormOpen" @click="startEditGroup(group)">Editar</button>
          <button class="button secondary delete" type="button" @click="pendingGroupDeleteId = group.id"><Trash2 :size="16" :stroke-width="1.8" aria-hidden="true" /> Borrar</button>
        </div>
      </div>
    </section>
    </aside>

    <div class="wide-main">
    <!-- En la cabecera de la seccion, a la derecha (solo en cliente: Teleport fuera de #teleports no se renderiza en SSR) -->
    <ClientOnly>
      <Teleport to="#staff-hero-actions">
        <button class="button secondary" type="button" @click="openCategoryDialog()">+ Nueva categoría</button>
        <button class="button" :disabled="formOpen" @click="startCreate()">+ Nuevo producto</button>
      </Teleport>
    </ClientOnly>

    <p v-if="loading" class="muted">Cargando carta…</p>
    <p v-if="loadError" class="muted" style="color: var(--danger)">{{ loadError }}</p>

    <!-- Crear o editar un producto: en un modal, encima de la carta -->
    <dialog
      id="item-dialog"
      ref="itemDialog"
      class="group-dialog item-dialog"
      aria-labelledby="item-dialog-title"
      @click.self="cancelForm"
      @cancel="onItemDialogCancel"
      @close="onItemDialogClose"
    />
    <Teleport v-if="formShown" defer to="#item-dialog">
    <form class="item-form group-form" @submit.prevent="submitForm">
      <div class="dialog-head">
        <h2 id="item-dialog-title">{{ form.id ? "Editar producto" : "Nuevo producto" }}</h2>
        <button type="button" class="close" aria-label="Cerrar" :disabled="saving" @click="cancelForm">×</button>
      </div>

      <!-- Imagen a la izquierda de los datos principales (en movil, encima) -->
      <div class="item-top">
        <div class="item-image">
          <!-- Quitar la principal: si hay mas fotos, la primera pasa a serlo -->
          <div v-if="form.imageUrl" class="image-main">
            <MenuPhoto :src="resolveImageUrl(form.imageUrl)" :name="form.name || '?'" alt="" class="image-preview" />
            <button type="button" class="image-remove" title="Quitar la foto" aria-label="Quitar la foto principal" @click="removeMainImage">
              <Trash2 :size="16" :stroke-width="1.8" aria-hidden="true" />
            </button>
          </div>
          <div v-else class="image-placeholder" aria-hidden="true"><ImageOff :size="28" :stroke-width="1.5" /></div>
          <label class="button secondary upload-button" :class="{ disabled: uploading }">
            <input type="file" accept="image/png,image/jpeg,image/webp,image/gif" class="visually-hidden" :disabled="uploading" @change="handleImageUpload" />
            {{ uploading ? "Subiendo…" : form.imageUrl ? "Cambiar foto" : "Subir foto" }}
          </label>
          <!-- text, no url: al subir un archivo queda una ruta relativa (/uploads/…), que type="url" rechaza -->
          <input v-model="form.imageUrl" type="text" inputmode="url" placeholder="o pega una URL" aria-label="URL de la imagen" class="image-url" />
          <span v-if="uploadError" class="muted" style="color: var(--danger)">{{ uploadError }}</span>
          <!-- Mas fotos: salen en la ficha del producto, tras la principal. Un toque en una la hace principal -->
          <div v-if="form.imageUrl" class="extra-images">
            <div v-for="(url, i) in form.extraImageUrls" :key="url" class="extra-image">
              <button type="button" class="extra-image-pick" title="Hacer principal" :aria-label="`Hacer principal la foto ${i + 2}`" @click="makeMainImage(i)">
                <img :src="resolveImageUrl(url) ?? ''" alt="" loading="lazy" />
              </button>
              <button type="button" class="extra-image-remove" :aria-label="`Quitar la foto ${i + 2}`" @click="form.extraImageUrls.splice(i, 1)">
                <X :size="12" :stroke-width="2.4" />
              </button>
            </div>
            <label v-if="form.extraImageUrls.length < MAX_EXTRA_IMAGES" class="extra-image-add" :class="{ disabled: uploading }" title="Añadir más fotos">
              <input type="file" multiple accept="image/png,image/jpeg,image/webp,image/gif" class="visually-hidden" :disabled="uploading" @change="handleExtraImagesUpload" />
              <ImagePlus :size="18" :stroke-width="1.8" aria-hidden="true" />
              <span class="visually-hidden">Añadir más fotos</span>
            </label>
          </div>
        </div>
        <div class="item-fields">
        <label class="field">
          <span class="muted">Categoría</span>
          <select v-model="form.categoryId" required>
            <option v-for="category in categories" :key="category.id" :value="category.id">
              {{ category.name }}
            </option>
          </select>
        </label>

        <label class="field">
          <span class="muted">Nombre</span>
          <input v-model="form.name" type="text" required maxlength="120" />
        </label>

        <label class="field">
          <span class="muted">Descripción</span>
          <textarea v-model="form.description" rows="2" maxlength="400"></textarea>
        </label>

        <label class="field">
          <span class="muted price-label">
            Precio (COP)
            <NuxtLink v-if="form.id" class="history-link" :to="{ path: '/staff', query: { s: 'precios', producto: form.id } }">Historial de precios</NuxtLink>
          </span>
          <input v-model.number="form.priceCents" type="number" min="0" step="1" required />
          <!-- Coste de materia prima (receta x precio de los insumos), para decidir el precio -->
          <span v-if="editCost?.hasRecipe && editCost.costCents != null" class="muted price-cost">
            <FoodCostChip :pct="foodCostPct(editCost.costCents, form.priceCents)" :incomplete="editCost.missing.length > 0" />
            Coste {{ formatPrice(Math.round(editCost.costCents)) }} · margen {{ formatPrice(Math.round(form.priceCents - editCost.costCents)) }}
            <template v-if="editCost.missing.length"> · incompleto (insumos sin precio)</template>
          </span>
          <span v-else-if="editCost && !editCost.hasRecipe" class="muted price-cost">Sin receta: no se puede calcular el coste (Inventario → Recetas).</span>
        </label>
        </div>
      </div>

      <!-- Combo de precio cerrado: lo que lleva, fijo o para elegir uno al pedir -->
      <div class="field combo-field">
        <label class="field-inline">
          <input v-model="form.isCombo" type="checkbox" role="switch" @change="onComboToggle" />
          <span>Combo de precio cerrado</span>
        </label>
        <template v-if="form.isCombo">
          <span class="muted">
            Qué lleva. Cada parte es un producto fijo o, si añades varios, se elige uno al pedir (p. ej. «Café»: Americano o
            Capuccino). Al servirlo se descuentan del inventario las recetas de lo que lleva.
          </span>
          <div v-for="(slot, i) in form.comboSlots" :key="i" class="combo-slot">
            <div class="combo-slot-head">
              <input v-model.number="slot.quantity" type="number" min="1" max="10" class="combo-qty" required aria-label="Cantidad" />
              <span class="muted">×</span>
              <input
                v-if="slot.menuItemIds.length > 1"
                v-model="slot.label"
                type="text"
                maxlength="40"
                placeholder="Nombre de la elección (ej. Café)"
                aria-label="Nombre de la elección"
              />
              <span v-else class="muted combo-fixed">{{ slot.menuItemIds.length ? "Fijo" : "Elige un producto" }}</span>
              <button class="button secondary" type="button" @click="form.comboSlots.splice(i, 1)">Quitar</button>
            </div>
            <div class="combo-products">
              <span v-for="id in slot.menuItemIds" :key="id" class="modifier-chip">
                {{ productName(id) }}
                <button type="button" class="chip-remove" :aria-label="`Quitar ${productName(id)}`" @click="slot.menuItemIds = slot.menuItemIds.filter((x) => x !== id)">×</button>
              </span>
              <select :aria-label="slot.menuItemIds.length ? 'Añadir otra opción para elegir' : 'Elegir producto'" @change="addToSlot(slot, $event)">
                <option value="">{{ slot.menuItemIds.length ? "+ Otra opción a elegir…" : "Elige producto…" }}</option>
                <optgroup v-for="category in categories" :key="category.id" :label="category.name">
                  <option
                    v-for="p in category.items.filter((x) => !x.isCombo && x.id !== form.id && !slot.menuItemIds.includes(x.id))"
                    :key="p.id"
                    :value="p.id"
                  >
                    {{ p.name }} ({{ formatPrice(p.priceCents) }}){{ p.onlyInCombos ? " · solo en combos" : "" }}{{ p.available ? "" : " · oculto" }}
                  </option>
                </optgroup>
              </select>
            </div>
          </div>
          <button class="button secondary" type="button" @click="form.comboSlots.push({ label: '', quantity: 1, menuItemIds: [] })">+ Añadir parte</button>
          <span v-if="comboSeparatePrice" class="muted">
            Por separado: {{ formatPrice(comboSeparatePrice) }}<template v-if="comboSeparatePrice > form.priceCents">
              · el cliente ahorra {{ formatPrice(comboSeparatePrice - form.priceCents) }}</template>
            (con la opción más barata de cada elección).
          </span>
        </template>
      </div>

      <!-- Combo: lo que se elige al pedirlo son las personalizaciones de sus partes (la Leche del
           Capuccino), que se muestran aqui; las propias del combo quedan plegadas. -->
      <div v-if="form.isCombo" class="field">
        <span class="muted">Personalizaciones de las partes</span>
        <p v-if="!comboPartModifiers.length" class="muted part-mods-empty">
          Ninguna parte tiene personalizaciones. Se asignan en cada producto (p. ej. la Leche en el Capuccino).
        </p>
        <ul v-else class="part-mods">
          <li v-for="part in comboPartModifiers" :key="part.id">
            <strong>{{ part.name }}</strong>
            <span v-if="part.choice" class="muted"> (si se elige)</span>:
            <span v-for="(m, k) in part.modifiers" :key="m.group.id" :title="modifierTitle(m)"
              >{{ k ? " · " : "" }}{{ m.group.name }} <span class="muted">({{ modifierDefaultLabel(m) }})</span></span
            >
          </li>
        </ul>
        <span class="muted">Al pedir el combo se eligen como en cada producto. Para cambiarlas, edita el producto.</span>
      </div>

      <!-- Plegadas por defecto: la lista de grupos es larga y casi siempre se deja igual -->
      <details v-if="groups.length" class="field modifiers-details">
        <summary class="muted">
          {{ form.isCombo ? "Personalizaciones propias del combo" : "Personalizaciones" }} ({{ form.modifiers.length }})
        </summary>
        <div v-for="group in groups" :key="group.id" class="modifier-row">
          <label class="field-inline">
            <input
              type="checkbox"
              role="switch"
              :checked="form.modifiers.some((m) => m.groupId === group.id)"
              @change="toggleModifier(group, ($event.target as HTMLInputElement).checked)"
            />
            <span>{{ group.name }}</span>
          </label>
          <select
            v-if="modifierOf(group.id)"
            v-model="modifierOf(group.id)!.defaultOptionId"
            :required="group.minSelect > 0"
            :aria-label="`${group.name} por defecto`"
          >
            <option value="" :disabled="group.minSelect > 0">
              {{ group.minSelect > 0 ? "¿Cuál lleva normalmente?" : "Normalmente: ninguna" }}
            </option>
            <option v-for="o in group.options" :key="o.id" :value="o.id">Normalmente: {{ o.name }}</option>
          </select>
        </div>
        <span class="muted">La opción "normal" es la de la receta: se sirve si no piden otra y no suma suplemento aparte del suyo. En las opcionales suele ser "ninguna".</span>
      </details>

      <!-- «Va bien con»: lo que se sugiere al pedirlo, en «Tomar pedido» y en el carrito de la web -->
      <div class="field">
        <span class="muted">Va bien con (se sugiere al pedirlo en «Tomar pedido» y en el carrito; como mucho {{ MAX_PAIRINGS }})</span>
        <div class="combo-products">
          <span v-for="(id, i) in form.pairingIds" :key="id" class="modifier-chip">
            {{ i + 1 }}. {{ productName(id) }}<template v-if="!isOnMenu(id)"> · no se sugiere (oculto)</template>
            <button type="button" class="chip-remove" :aria-label="`Quitar ${productName(id)}`" @click="form.pairingIds.splice(i, 1)">×</button>
          </span>
          <select v-if="form.pairingIds.length < MAX_PAIRINGS" aria-label="Añadir un producto que va bien con este" @change="addPairing($event)">
            <option value="">{{ form.pairingIds.length ? "+ Otro…" : "Elige producto…" }}</option>
            <optgroup v-for="category in categories" :key="category.id" :label="category.name">
              <option
                v-for="p in category.items.filter((x) => x.id !== form.id && !x.onlyInCombos && !form.pairingIds.includes(x.id))"
                :key="p.id"
                :value="p.id"
              >
                {{ p.name }} ({{ formatPrice(p.priceCents) }}){{ p.available ? "" : " · oculto" }}
              </option>
            </optgroup>
          </select>
        </div>
      </div>

      <!-- Mosaico de la carta publica: los mas grandes se ven mas -->
      <div class="field">
        <span class="muted">Tamaño en la carta<template v-if="form.tileSize !== 'NORMAL' && !form.imageUrl"> · sin foto luce poco: mejor súbele una</template></span>
        <div class="tile-sizes" role="radiogroup" aria-label="Tamaño en la carta">
          <button
            v-for="(label, size) in TILE_LABELS"
            :key="size"
            type="button"
            role="radio"
            class="tile-size"
            :class="{ active: form.tileSize === size }"
            :aria-checked="form.tileSize === size"
            @click="form.tileSize = size"
          >
            <span class="tile-shape" :class="size" aria-hidden="true"><i v-for="n in 4" :key="n" /></span>
            {{ label }}
          </button>
        </div>
      </div>

      <label class="field-inline">
        <input v-model="form.available" type="checkbox" role="switch" />
        <span class="muted">Disponible (desmárcalo si se agota o para ocultarlo)</span>
      </label>
      <template v-if="!form.isCombo">
        <label class="field-inline">
          <input v-model="form.onlyInCombos" type="checkbox" role="switch" />
          <span class="muted">Solo en combos (no aparece suelto en la carta)</span>
        </label>
        <span v-if="form.onlyInCombos" class="muted">
          No sale en la carta ni en «Tomar pedido», pero se puede poner en un combo y su receta se descuenta al servirlo.
        </span>
      </template>

      <p v-if="formError" class="muted" style="color: var(--danger)">{{ formError }}</p>

      <div class="form-actions">
        <button class="button" type="submit" :disabled="saving">
          {{ saving ? "Guardando…" : "Guardar" }}
        </button>
        <button class="button secondary cancel" type="button" :disabled="saving" @click="cancelForm">
          <X :size="16" :stroke-width="1.8" aria-hidden="true" />
          Cancelar
        </button>
      </div>
    </form>
    </Teleport>

    <!-- Una categoria por grupo plegable, como en Recetas y Conteo; empiezan plegadas. -->
    <p class="muted categories-hint">Arrastra <GripVertical :size="14" :stroke-width="2" aria-hidden="true" class="inline-icon" /> para cambiar el orden de las categorías.</p>
    <p v-if="reorderError" class="muted" style="color: var(--danger)">{{ reorderError }}</p>
    <!-- Fotos que no cargan: el cliente ve la inicial del producto en su lugar -->
    <div v-if="brokenPhotoItems.length" class="card photo-warning" role="status">
      <ImageOff :size="18" :stroke-width="2" aria-hidden="true" />
      <p>
        {{ brokenPhotoItems.length === 1 ? "La foto de este producto no carga" : `Las fotos de ${brokenPhotoItems.length} productos no cargan` }}
        (en la carta sale su inicial):
        <!-- Los 5 primeros (cada fila lleva tambien su aviso): con muchos, la lista no crece sin fin -->
        <template v-for="(b, i) in brokenPhotoItems.slice(0, 5)" :key="b.item.id">
          <button type="button" class="link-button" @click="startEdit(b.item, b.categoryId)">{{ b.item.name }}</button>{{
            i < Math.min(brokenPhotoItems.length, 5) - 1 ? ", " : brokenPhotoItems.length > 5 ? ` y ${brokenPhotoItems.length - 5} más.` : "."
          }}
        </template>
        Vuelve a subirla al editarlo.
      </p>
    </div>
    <!-- Crear o renombrar una categoria -->
    <dialog ref="categoryDialog" class="group-dialog category-dialog" aria-labelledby="category-dialog-title" @click.self="closeCategoryDialog">
      <form class="group-form" @submit.prevent="submitCategory">
        <div class="dialog-head">
          <h2 id="category-dialog-title">{{ categoryForm.id ? "Editar categoría" : "Nueva categoría" }}</h2>
          <button type="button" class="close" aria-label="Cerrar" @click="closeCategoryDialog">×</button>
        </div>
        <label class="field">
          <span class="muted">Nombre</span>
          <input v-model="categoryForm.name" type="text" required maxlength="80" placeholder="Ej. Bebidas Calientes" />
        </label>
        <p v-if="categoryFormError" class="muted" style="color: var(--danger)">{{ categoryFormError }}</p>
        <div class="form-actions">
          <button class="button" type="submit" :disabled="savingCategory">{{ savingCategory ? "Guardando…" : "Guardar" }}</button>
          <button class="button secondary cancel" type="button" :disabled="savingCategory" @click="closeCategoryDialog"><X :size="16" :stroke-width="1.8" aria-hidden="true" /> Cancelar</button>
        </div>
      </form>
    </dialog>


    <CollapsibleGroup
      v-for="category in orderedCategories"
      :key="category.id"
      class="category"
      :class="{ dragging: dragId === category.id }"
      :data-category-id="category.id"
      :title="category.name"
      :open="isOpen(category.id)"
      @update:open="toggleCategory(category.id)"
    >
      <template #handle>
        <!-- Asa: se arrastra con raton o dedo; con el teclado, flechas arriba y abajo -->
        <button
          type="button"
          class="drag-handle"
          :aria-label="`Mover ${category.name} (flechas arriba y abajo)`"
          title="Arrastra para cambiar el orden"
          @pointerdown="startDrag($event, category.id)"
          @keydown.up.prevent="moveByKey(category.id, -1)"
          @keydown.down.prevent="moveByKey(category.id, 1)"
        >
          <GripVertical :size="18" :stroke-width="2" aria-hidden="true" />
        </button>
      </template>
      <template #meta>{{ category.items.length }}</template>
      <template #actions>
        <button type="button" class="icon-button" :aria-label="`Editar el nombre de ${category.name}`" title="Editar nombre" @click="openCategoryDialog(category)">
          <Pencil :size="16" :stroke-width="1.8" aria-hidden="true" />
        </button>
      </template>
      <!-- En la tablet, tarjetas en cuadricula con la foto arriba; en movil, una fila por producto -->
      <div v-if="category.items.length" class="item-grid">
      <div v-for="item in availableFirst(category.items)" :key="item.id" class="card item-row" :class="{ unavailable: !item.available, editing: formOpen && form.id === item.id }">
        <!-- Sin foto, la inicial: solo en las tarjetas, para que todas queden iguales -->
        <MenuPhoto :src="resolveImageUrl(item.imageUrl)" :name="item.name" alt="" loading="lazy" class="thumb" :class="{ 'thumb-empty': !item.imageUrl }" />
        <div class="item-info">
          <strong>{{ item.name }}</strong>
          <span v-if="item.featured" class="featured-label"> · destacado</span>
          <span v-if="item.tileSize !== 'NORMAL'" class="featured-label"> · {{ TILE_LABELS[item.tileSize].toLowerCase() }}</span>
          <span v-if="brokenPhotos.has(item.id)" class="photo-broken"> · la foto no carga</span>
          <span v-if="!item.available" class="muted"> · oculto</span>
          <span v-if="item.onlyInCombos" class="muted only-combos"> · solo en combos</span>
          <p v-if="item.description" class="muted item-description">{{ item.description }}</p>
          <p class="muted item-price">{{ formatPrice(item.priceCents) }}</p>
          <p v-if="item.isCombo" class="muted combo-summary">Combo: {{ comboSummary(item) }}</p>
          <p v-if="normalModifiers(item).length" class="item-modifiers">
            <span v-for="m in normalModifiers(item)" :key="m.group.id" class="modifier-chip" :title="modifierTitle(m)">
              {{ m.group.name }}<span class="muted">: {{ modifierDefaultLabel(m) }}</span>
            </span>
          </p>
          <p v-if="missingDefaults(item).length" class="muted" style="color: var(--danger)">
            Elige qué lleva normalmente de: {{ missingDefaults(item).join(", ") }}
          </p>
          <p v-if="deleteError === item.id" class="muted" style="color: var(--danger)">No se pudo borrar el producto</p>
        </div>
        <!-- Bolsas de cafe: nombre, precio y disponibilidad los fija su cafe al guardarlo -->
        <div v-if="item.coffee" class="item-actions">
          <NuxtLink class="button secondary" style="text-decoration: none" :to="{ query: { s: 'cafe' } }">Editar en Café en grano</NuxtLink>
        </div>
        <div v-else-if="pendingDeleteId === item.id" class="item-actions">
          <span class="muted">¿Borrar?</span>
          <button class="button secondary delete" type="button" :disabled="deleting" @click="confirmRemove(item)"><Trash2 :size="16" :stroke-width="1.8" aria-hidden="true" /> Sí</button>
          <button class="button secondary" type="button" :disabled="deleting" @click="pendingDeleteId = ''">No</button>
        </div>
        <div v-else class="item-actions">
          <!-- Destacado: el primero de su categoria y con «Recomendado» en la carta -->
          <button
            class="button secondary feature-btn"
            :class="{ active: item.featured }"
            type="button"
            :aria-pressed="item.featured"
            :aria-label="item.featured ? `Dejar de destacar ${item.name}` : `Destacar ${item.name} en la carta`"
            :title="item.featured ? 'Destacado en la carta: pulsa para quitarlo' : 'Destacar en la carta'"
            :disabled="featuringId === item.id"
            @click="toggleFeatured(item)"
          >
            <Star :size="16" :stroke-width="1.8" aria-hidden="true" />
          </button>
          <button class="button secondary" type="button" @click="startEdit(item, category.id)">Editar</button>
          <button class="button secondary delete" type="button" :aria-label="`Borrar ${item.name}`" title="Borrar" @click="pendingDeleteId = item.id"><Trash2 :size="16" :stroke-width="1.8" aria-hidden="true" /> <span class="delete-text">Borrar</span></button>
        </div>
      </div>
      </div>
      <EmptyState v-if="!category.items.length" compact :icon="PackageOpen" title="Sin productos en esta categoría" />
    </CollapsibleGroup>
    </div>
  </section>
</template>

<script setup lang="ts">
import type { TileSize } from "~/utils/bento";
import FoodCostChip from "~/components/FoodCostChip.vue";
import { foodCostPct, PRODUCT_COSTS_QUERY, type ProductCost } from "~/composables/useInventory";
import { useDialogContent } from "~/composables/useDialogContent";
import MobileTabs from "~/components/MobileTabs.vue";
import EmptyState from "~/components/EmptyState.vue";
import CollapsibleGroup from "~/components/CollapsibleGroup.vue";
import { GripVertical, ImageOff, ImagePlus, PackageOpen, Pencil, SlidersHorizontal, Star, Trash2, X } from "lucide-vue-next";
import { gql } from "graphql-tag";

interface ModifierOptionAdmin {
  id: string;
  name: string;
  priceDeltaCents: number;
  available: boolean;
}

interface ModifierGroupAdmin {
  id: string;
  name: string;
  minSelect: number;
  maxSelect: number;
  options: ModifierOptionAdmin[];
}

const TILE_LABELS: Record<TileSize, string> = { NORMAL: "Normal", ANCHO: "Ancho", ALTO: "Alto", GRANDE: "Grande" };

interface MenuItemAdmin {
  id: string;
  name: string;
  description: string | null;
  priceCents: number;
  imageUrl: string | null;
  extraImageUrls: string[];
  available: boolean;
  featured: boolean;
  tileSize: TileSize;
  modifiers: {
    defaultOptionId: string | null;
    comboPartName: string | null;
    group: { id: string; name: string; minSelect: number; isCombo: boolean };
  }[];
  isCombo: boolean;
  onlyInCombos: boolean;
  comboItems: { label: string | null; quantity: number; products: { id: string; name: string }[] }[];
  pairingIds: string[];
  /** Bolsa de cafe en grano: se edita desde su cafe, no aqui. */
  coffee: { id: string } | null;
}

interface MenuCategoryAdmin {
  id: string;
  name: string;
  order: number;
  items: MenuItemAdmin[];
}

const ADMIN_MENU_QUERY = gql`
  query AdminMenu {
    menu {
      id
      name
      order
      items(includeUnavailable: true) {
        id
        name
        description
        priceCents
        imageUrl
        extraImageUrls
        available
        featured
        tileSize
        coffee {
          id
        }
        isCombo
        onlyInCombos
        pairingIds
        comboItems {
          label
          quantity
          products {
            id
            name
          }
        }
        modifiers {
          defaultOptionId
          comboPartName
          group {
            id
            name
            minSelect
            isCombo
          }
        }
      }
    }
    modifierGroups {
      id
      name
      minSelect
      maxSelect
      options(includeUnavailable: true) {
        id
        name
        priceDeltaCents
        available
      }
    }
  }
`;

const CREATE_MODIFIER_GROUP = gql`
  mutation CreateModifierGroup($input: ModifierGroupInput!) {
    createModifierGroup(input: $input) {
      id
    }
  }
`;

const UPDATE_MODIFIER_GROUP = gql`
  mutation UpdateModifierGroup($id: ID!, $input: ModifierGroupInput!) {
    updateModifierGroup(id: $id, input: $input) {
      id
    }
  }
`;

const DELETE_MODIFIER_GROUP = gql`
  mutation DeleteModifierGroup($id: ID!) {
    deleteModifierGroup(id: $id)
  }
`;

const CREATE_MENU_CATEGORY = gql`
  mutation CreateMenuCategory($name: String!, $order: Int) {
    createMenuCategory(name: $name, order: $order) {
      id
    }
  }
`;

const UPDATE_MENU_CATEGORY = gql`
  mutation UpdateMenuCategory($id: ID!, $name: String, $order: Int) {
    updateMenuCategory(id: $id, name: $name, order: $order) {
      id
    }
  }
`;

const CREATE_MENU_ITEM = gql`
  mutation CreateMenuItem($input: MenuItemInput!) {
    createMenuItem(input: $input) {
      id
    }
  }
`;

const UPDATE_MENU_ITEM = gql`
  mutation UpdateMenuItem($id: ID!, $input: MenuItemInput!) {
    updateMenuItem(id: $id, input: $input) {
      id
    }
  }
`;

const DELETE_MENU_ITEM = gql`
  mutation DeleteMenuItem($id: ID!) {
    deleteMenuItem(id: $id)
  }
`;

const { result, loading, error, refetch } = useQuery<{ menu: MenuCategoryAdmin[]; modifierGroups: ModifierGroupAdmin[] }>(
  ADMIN_MENU_QUERY
);
const categories = computed(() => result.value?.menu ?? []);
const groups = computed(() => result.value?.modifierGroups ?? []);
const loadError = computed(() => (error.value ? "No se pudo cargar la carta." : ""));
const { resolveImageUrl } = useImageUrl();

// Productos cuya foto no carga (se comprueban todas, tambien las de las categorias plegadas).
const brokenPhotos = useBrokenPhotos(() =>
  categories.value.flatMap((c) => c.items.map((i) => ({ id: i.id, url: resolveImageUrl(i.imageUrl) })))
);
const brokenPhotoItems = computed(() =>
  categories.value.flatMap((c) => c.items.filter((i) => brokenPhotos.value.has(i.id)).map((item) => ({ item, categoryId: c.id })))
);

// --- Categorías: crear y renombrar (en un modal) y reordenar arrastrando en la lista. Sin borrar,
// para no dejar productos huérfanos. ---
const categoryDialog = ref<HTMLDialogElement | null>(null);
const savingCategory = ref(false);
const categoryFormError = ref("");
const categoryForm = reactive({ id: "", name: "" });

function openCategoryDialog(category?: MenuCategoryAdmin) {
  Object.assign(categoryForm, { id: category?.id ?? "", name: category?.name ?? "" });
  categoryFormError.value = "";
  mobileTab.value = "productos";
  categoryDialog.value?.showModal();
}

function closeCategoryDialog() {
  if (!savingCategory.value) categoryDialog.value?.close();
}

async function submitCategory() {
  const name = categoryForm.name.trim();
  if (!name) return;
  savingCategory.value = true;
  categoryFormError.value = "";
  try {
    if (categoryForm.id) {
      const { mutate } = useMutation(UPDATE_MENU_CATEGORY);
      await mutate({ id: categoryForm.id, name });
    } else {
      const { mutate } = useMutation(CREATE_MENU_CATEGORY);
      // Al final de la lista
      await mutate({ name, order: Math.max(-1, ...categories.value.map((c) => c.order)) + 1 });
    }
    await refetch();
    categoryDialog.value?.close();
  } catch (err: any) {
    categoryFormError.value = err?.message ?? "No se pudo guardar la categoría";
  } finally {
    savingCategory.value = false;
  }
}

// Orden mientras se arrastra (ids); null: el de la carta.
const dragOrder = ref<string[] | null>(null);
const dragId = ref("");
const reorderError = ref("");
const orderedCategories = computed(() => {
  if (!dragOrder.value) return categories.value;
  const byId = new Map(categories.value.map((c) => [c.id, c]));
  return dragOrder.value.flatMap((id) => byId.get(id) ?? []);
});

// Con eventos de puntero (raton y pantalla tactil) en window: al reordenar, Vue mueve el elemento
// arrastrado en el DOM y perderia la captura del puntero.
function startDrag(event: PointerEvent, id: string) {
  if (event.button !== 0 || dragId.value) return;
  event.preventDefault();
  reorderError.value = "";
  dragId.value = id;
  dragOrder.value = categories.value.map((c) => c.id);
  window.addEventListener("pointermove", onDragMove);
  window.addEventListener("pointerup", endDrag);
  window.addEventListener("pointercancel", endDrag);
}

function onDragMove(event: PointerEvent) {
  if (!dragId.value) return;
  // Se coloca delante de la primera categoria cuya cabecera quede por debajo del puntero
  const others = [...document.querySelectorAll<HTMLElement>(".menu-admin [data-category-id]")].filter(
    (el) => el.dataset.categoryId !== dragId.value
  );
  let index = others.findIndex((el) => {
    const r = (el.querySelector(".group-title") ?? el).getBoundingClientRect();
    return event.clientY < r.top + r.height / 2;
  });
  if (index === -1) index = others.length;
  const ids = others.map((el) => el.dataset.categoryId!);
  ids.splice(index, 0, dragId.value);
  if (ids.join() !== dragOrder.value?.join()) dragOrder.value = ids;
  // Cerca de los bordes, la pagina se desplaza sola
  if (event.clientY < 90) window.scrollBy(0, -14);
  else if (event.clientY > window.innerHeight - 110) window.scrollBy(0, 14);
}

function endDrag() {
  window.removeEventListener("pointermove", onDragMove);
  window.removeEventListener("pointerup", endDrag);
  window.removeEventListener("pointercancel", endDrag);
  const ids = dragOrder.value;
  dragId.value = "";
  if (ids) saveOrder(ids);
}
onBeforeUnmount(endDrag);

function moveByKey(id: string, delta: number) {
  const ids = categories.value.map((c) => c.id);
  const from = ids.indexOf(id);
  const to = from + delta;
  if (from < 0 || to < 0 || to >= ids.length) return;
  ids.splice(to, 0, ...ids.splice(from, 1));
  dragOrder.value = ids;
  saveOrder(ids).then(() => {
    // El foco sigue en el asa de la categoria movida
    nextTick(() => document.querySelector<HTMLElement>(`.menu-admin [data-category-id="${id}"] .drag-handle`)?.focus());
  });
}

// Guarda como `order` la posicion de cada categoria (solo las que cambian).
async function saveOrder(ids: string[]) {
  const changed = ids
    .map((id, order) => ({ id, order }))
    .filter(({ id, order }) => categories.value.find((c) => c.id === id)?.order !== order);
  try {
    if (changed.length) {
      const { mutate } = useMutation(UPDATE_MENU_CATEGORY);
      await Promise.all(changed.map((c) => mutate(c)));
      await refetch();
    }
  } catch {
    reorderError.value = "No se pudo guardar el orden de las categorías";
  } finally {
    dragOrder.value = null;
  }
}

// --- Personalizaciones de una opcion como maximo: obligatorias (Leche) u opcionales (Adicion) ---
const groupFormOpen = ref(false);
const groupDialog = ref<HTMLDialogElement | null>(null);
// El modal se abre al abrir el formulario (ya pintado) y se cierra con el; Esc o el fondo lo cierran tambien.
const groupFormShown = useDialogContent(groupDialog, () => groupFormOpen.value);

function closeGroupForm() {
  if (!savingGroup.value) groupFormOpen.value = false;
}
const savingGroup = ref(false);
const groupFormError = ref("");

function emptyOption() {
  return { id: "" as string, name: "", priceDeltaCents: 0, available: true };
}

const groupForm = reactive({ id: "", name: "", required: true, options: [emptyOption()] });

function startCreateGroup() {
  Object.assign(groupForm, { id: "", name: "", required: true, options: [emptyOption(), emptyOption()] });
  groupFormError.value = "";
  groupFormOpen.value = true;
}

function startEditGroup(group: ModifierGroupAdmin) {
  Object.assign(groupForm, {
    id: group.id,
    name: group.name,
    required: group.minSelect > 0,
    options: group.options.map((o) => ({ ...o })),
  });
  groupFormError.value = "";
  groupFormOpen.value = true;
}

async function submitGroup() {
  savingGroup.value = true;
  groupFormError.value = "";
  try {
    const input = {
      name: groupForm.name.trim(),
      minSelect: groupForm.required ? 1 : 0,
      maxSelect: 1,
      options: groupForm.options.map((o) => ({
        id: o.id || null,
        name: o.name.trim(),
        priceDeltaCents: o.priceDeltaCents || 0,
        available: o.available,
      })),
    };
    if (groupForm.id) {
      const { mutate } = useMutation(UPDATE_MODIFIER_GROUP);
      await mutate({ id: groupForm.id, input });
    } else {
      const { mutate } = useMutation(CREATE_MODIFIER_GROUP);
      await mutate({ input });
    }
    await refetch();
    groupFormOpen.value = false;
  } catch (err: any) {
    groupFormError.value = err?.message ?? "No se pudo guardar la personalización";
  } finally {
    savingGroup.value = false;
  }
}

const pendingGroupDeleteId = ref("");
const groupDeleteError = ref("");

async function confirmRemoveGroup(group: ModifierGroupAdmin) {
  groupDeleteError.value = "";
  try {
    const { mutate } = useMutation(DELETE_MODIFIER_GROUP);
    await mutate({ id: group.id });
    await refetch();
  } catch {
    groupDeleteError.value = group.id;
  } finally {
    pendingGroupDeleteId.value = "";
  }
}

// Lo que lleva normalmente el producto en ese grupo (el nombre se busca en el grupo, que tiene las opciones).
function modifierDefaultLabel(m: MenuItemAdmin["modifiers"][number]) {
  const option = m.defaultOptionId ? groups.value.find((g) => g.id === m.group.id)?.options.find((o) => o.id === m.defaultOptionId) : null;
  if (option) return option.name;
  return m.group.minSelect > 0 ? "sin elegir" : "ninguna";
}

function modifierTitle(m: MenuItemAdmin["modifiers"][number]) {
  return `${m.group.name} (${m.group.minSelect > 0 ? "obligatoria" : "opcional"}) · normalmente: ${modifierDefaultLabel(m)}`;
}

// Grupos obligatorios sin opcion normal (se borro la que tenia): al pedirlo hay que elegirla cada vez.
function missingDefaults(item: MenuItemAdmin) {
  return normalModifiers(item).filter((m) => m.group.minSelect > 0 && !m.defaultOptionId).map((m) => m.group.name);
}

// Combo en el formulario: las personalizaciones de cada producto que lleva (las que se eligen al pedirlo).
const comboPartModifiers = computed(() => {
  if (!form.isCombo) return [];
  const items = categories.value.flatMap((c) => c.items);
  return form.comboSlots.flatMap((slot, si) =>
    slot.menuItemIds.flatMap((id) => {
      const item = items.find((i) => i.id === id);
      const modifiers = item ? normalModifiers(item) : [];
      return item && modifiers.length ? [{ id: `${si}-${id}`, name: item.name, choice: slot.menuItemIds.length > 1, modifiers }] : [];
    })
  );
});

// Las elecciones de un combo van como personalizaciones, pero se editan en su parte del formulario.
// Los ocultos al final de su categoria; el resto conserva el orden de la carta (sort estable)
function availableFirst(items: MenuItemAdmin[]) {
  return [...items].sort((a, b) => Number(!a.available) - Number(!b.available));
}

function normalModifiers(item: MenuItemAdmin) {
  // Sin los grupos a elegir del combo ni los que hereda de sus partes (no son suyos)
  return item.modifiers.filter((m) => !m.group.isCombo && !m.comboPartName);
}

function comboSummary(item: MenuItemAdmin) {
  return item.comboItems
    .map((s) => {
      const what = s.products.length > 1 ? `${s.label ?? "A elegir"} (${s.products.map((p) => p.name).join(" / ")})` : s.products[0]?.name ?? "?";
      return `${s.quantity > 1 ? `${s.quantity}× ` : ""}${what}`;
    })
    .join(" + ");
}

const allItems = computed(() => categories.value.flatMap((c) => c.items));
function productName(id: string) {
  return allItems.value.find((i) => i.id === id)?.name ?? "Producto borrado";
}

// Como en la API (menu/resolvers.ts).
const MAX_PAIRINGS = 4;

function addPairing(event: Event) {
  const select = event.target as HTMLSelectElement;
  if (select.value && !form.pairingIds.includes(select.value)) form.pairingIds.push(select.value);
  select.value = "";
}

// En la carta (y por tanto sugerible): disponible y que se vende suelto.
function isOnMenu(id: string) {
  const item = allItems.value.find((i) => i.id === id);
  return !!item && item.available && !item.onlyInCombos;
}

function addToSlot(slot: { menuItemIds: string[] }, event: Event) {
  const select = event.target as HTMLSelectElement;
  if (select.value) slot.menuItemIds.push(select.value);
  select.value = "";
}

function onComboToggle() {
  if (form.isCombo && !form.comboSlots.length) form.comboSlots.push({ label: "", quantity: 1, menuItemIds: [] });
}

// Lo que costaria por separado (en cada eleccion, la opcion mas barata): para ver el ahorro.
const comboSeparatePrice = computed(() =>
  form.comboSlots.reduce((sum, slot) => {
    const prices = slot.menuItemIds.map((id) => allItems.value.find((i) => i.id === id)?.priceCents ?? 0);
    return sum + (prices.length ? Math.min(...prices) * (Number(slot.quantity) || 1) : 0);
  }, 0)
);

function productsWithoutDefault(group: ModifierGroupAdmin) {
  if (!group.minSelect) return [];
  return categories.value
    .flatMap((c) => c.items)
    .filter((i) => normalModifiers(i).some((m) => m.group.id === group.id && !m.defaultOptionId))
    .map((i) => i.name);
}

function productsUsing(groupId: string) {
  const names = categories.value.flatMap((c) => c.items).filter((i) => normalModifiers(i).some((m) => m.group.id === groupId)).map((i) => i.name);
  return names.length ? `En: ${names.join(", ")}` : "Sin productos asignados";
}

const formOpen = ref(false);
const saving = ref(false);
const formError = ref("");

function emptyForm() {
  return {
    id: "" as string,
    categoryId: "",
    name: "",
    description: "",
    priceCents: 0,
    imageUrl: "",
    extraImageUrls: [] as string[],
    available: true,
    modifiers: [] as { groupId: string; defaultOptionId: string }[],
    isCombo: false,
    onlyInCombos: false,
    tileSize: "NORMAL" as TileSize,
    comboSlots: [] as { label: string; quantity: number | ""; menuItemIds: string[] }[],
    pairingIds: [] as string[],
  };
}

function modifierOf(groupId: string) {
  return form.modifiers.find((m) => m.groupId === groupId);
}

function toggleModifier(group: ModifierGroupAdmin, checked: boolean) {
  // Obligatoria: se propone la primera; opcional: sin ninguna por defecto.
  const defaultOptionId = group.minSelect > 0 ? group.options[0]?.id ?? "" : "";
  if (checked) form.modifiers.push({ groupId: group.id, defaultOptionId });
  else form.modifiers = form.modifiers.filter((m) => m.groupId !== group.id);
}

const form = reactive(emptyForm());

// --- Pestañas en movil ---
type MobileTab = "productos" | "personalizaciones";
const mobileTabs = computed(() => [
  { id: "productos", label: "Productos", count: categories.value.reduce((n, c) => n + c.items.length, 0) },
  { id: "personalizaciones", label: "Personalizaciones", count: groups.value.length },
]);
const mobileTab = ref<MobileTab>("productos");

// Una categoria abierta como mucho: al abrir otra, se cierra la que hubiera.
const openCategory = ref("");
function isOpen(id: string) {
  return openCategory.value === id;
}
function toggleCategory(id: string) {
  const closesAnother = !!openCategory.value && openCategory.value !== id;
  if (closesAnother) holdInPlace(id);
  openCategory.value = isOpen(id) ? "" : id;
}

/** Si la que se cierra esta mas arriba, la pagina encoge: se compensa el scroll mientras dura la
    animacion (ExpandTransition) para que la cabecera pulsada no se vaya de la pantalla. */
function holdInPlace(id: string) {
  const title = document.querySelector<HTMLElement>(`.menu-admin [data-category-id="${id}"] .group-title`);
  if (!title) return;
  const top = title.getBoundingClientRect().top;
  const until = performance.now() + 400;
  const stop = () => (stopped = true);
  let stopped = false;
  // Si se desliza la pagina a la vez, manda quien la usa
  window.addEventListener("wheel", stop, { once: true, passive: true });
  window.addEventListener("touchmove", stop, { once: true, passive: true });
  const step = () => {
    if (!stopped && title.isConnected) window.scrollBy({ top: title.getBoundingClientRect().top - top, behavior: "instant" });
    if (!stopped && performance.now() < until) return requestAnimationFrame(step);
    window.removeEventListener("wheel", stop);
    window.removeEventListener("touchmove", stop);
  };
  requestAnimationFrame(step);
}

function startCreate(categoryId?: string) {
  // "+ Nuevo producto" esta en la cabecera: se puede pulsar desde otra pestaña
  mobileTab.value = "productos";
  Object.assign(form, emptyForm());
  form.categoryId = categoryId ?? categories.value[0]?.id ?? "";
  formError.value = "";
  formOpen.value = true;
}

function startEdit(item: MenuItemAdmin, categoryId: string) {
  Object.assign(form, {
    id: item.id,
    categoryId,
    name: item.name,
    description: item.description ?? "",
    priceCents: item.priceCents,
    imageUrl: item.imageUrl ?? "",
    extraImageUrls: [...item.extraImageUrls],
    available: item.available,
    modifiers: normalModifiers(item).map((m) => ({ groupId: m.group.id, defaultOptionId: m.defaultOptionId ?? "" })),
    isCombo: item.isCombo,
    onlyInCombos: item.onlyInCombos,
    tileSize: item.tileSize,
    comboSlots: item.comboItems.map((s) => ({ label: s.label ?? "", quantity: s.quantity, menuItemIds: s.products.map((p) => p.id) })),
    pairingIds: [...item.pairingIds],
  });
  formError.value = "";
  formOpen.value = true;
}

function cancelForm() {
  if (saving.value) return;
  formOpen.value = false;
  formError.value = "";
}

// Crear o editar un producto en un modal: se abre con el formulario (ya pintado dentro) y se cierra
// con el. Esc o el fondo lo cierran tambien (no mientras guarda).
const itemDialog = ref<HTMLDialogElement | null>(null);
const formShown = useDialogContent(itemDialog, () => formOpen.value);

function onItemDialogCancel(event: Event) {
  if (saving.value) event.preventDefault();
}

function onItemDialogClose() {
  if (formOpen.value) cancelForm();
}

const { uploading, uploadError, uploadFromInput, uploadFile } = useImageUpload();

async function handleImageUpload(event: Event) {
  const url = await uploadFromInput(event);
  if (url) form.imageUrl = url;
}

// Como en la API (MAX_EXTRA_IMAGES): fotos ademas de la principal.
const MAX_EXTRA_IMAGES = 8;

/** Sube las fotos elegidas (varias a la vez) y las añade tras las que ya hay, hasta el maximo. */
async function handleExtraImagesUpload(event: Event) {
  const input = event.target as HTMLInputElement;
  const files = [...(input.files ?? [])].slice(0, MAX_EXTRA_IMAGES - form.extraImageUrls.length);
  input.value = "";
  for (const file of files) {
    const url = await uploadFile(file);
    if (!url) break; // el motivo queda en uploadError
    form.extraImageUrls.push(url);
  }
}

/** Quita la foto principal; la primera de las demas, si hay, ocupa su sitio. */
function removeMainImage() {
  form.imageUrl = form.extraImageUrls.shift() ?? "";
}

/** Cambia la foto principal por una de las demas (la principal pasa a su sitio). */
function makeMainImage(index: number) {
  const main = form.imageUrl.trim();
  const picked = form.extraImageUrls[index];
  if (main) form.extraImageUrls.splice(index, 1, main);
  else form.extraImageUrls.splice(index, 1);
  form.imageUrl = picked;
}

async function submitForm() {
  const comboSlots = form.isCombo ? form.comboSlots.filter((s) => s.menuItemIds.length) : [];
  if (form.isCombo && !comboSlots.length) {
    formError.value = "Añade al menos un producto al combo (o desmarca «Combo de precio cerrado»)";
    return;
  }
  saving.value = true;
  formError.value = "";
  try {
    const input = {
      categoryId: form.categoryId,
      name: form.name.trim(),
      description: form.description.trim() || null,
      priceCents: form.priceCents,
      imageUrl: form.imageUrl.trim() || null,
      // Sin principal no hay ficha: las demas se quitan con ella.
      extraImageUrls: form.imageUrl.trim() ? form.extraImageUrls : [],
      available: form.available,
      onlyInCombos: !form.isCombo && form.onlyInCombos,
      tileSize: form.tileSize,
      modifiers: form.modifiers.map((m) => ({ groupId: m.groupId, defaultOptionId: m.defaultOptionId || null })),
      comboItems: comboSlots.map((s) => ({ label: s.label.trim() || null, quantity: Number(s.quantity) || 1, menuItemIds: s.menuItemIds })),
      pairingIds: form.pairingIds,
    };
    if (form.id) {
      const { mutate } = useMutation(UPDATE_MENU_ITEM);
      await mutate({ id: form.id, input });
    } else {
      const { mutate } = useMutation(CREATE_MENU_ITEM);
      await mutate({ input });
    }
    await refetch();
    formOpen.value = false;
    // Que se vea donde ha quedado (nuevo, o movido a otra categoria que estaba plegada)
    openCategory.value = input.categoryId;
  } catch (err: any) {
    formError.value = err?.message ?? "No se pudo guardar el producto";
  } finally {
    saving.value = false;
  }
}

const pendingDeleteId = ref("");
const deleteError = ref("");
const deleting = ref(false);

// Destacar en la carta (o dejar de hacerlo).
const SET_FEATURED = gql`
  mutation SetMenuItemFeatured($id: ID!, $featured: Boolean!) {
    setMenuItemFeatured(id: $id, featured: $featured) { id featured }
  }
`;
const featuringId = ref("");
async function toggleFeatured(item: MenuItemAdmin) {
  featuringId.value = item.id;
  try {
    await useMutation(SET_FEATURED).mutate({ id: item.id, featured: !item.featured });
    await refetch();
  } finally {
    featuringId.value = "";
  }
}

async function confirmRemove(item: MenuItemAdmin) {
  deleting.value = true;
  deleteError.value = "";
  try {
    const { mutate } = useMutation(DELETE_MENU_ITEM);
    await mutate({ id: item.id });
    await refetch();
  } catch {
    deleteError.value = item.id;
  } finally {
    deleting.value = false;
    pendingDeleteId.value = "";
  }
}

// Coste del producto que se edita (solo con el modal abierto sobre uno existente).
// Al abrir el modal se vuelve a pedir (cache-and-network), por si cambiaron recetas o precios.
const { result: costsResult } = useQuery<{ productCosts: ProductCost[] }>(PRODUCT_COSTS_QUERY, null, () => ({
  enabled: formShown.value && !!form.id,
  fetchPolicy: "cache-and-network",
}));
const editCost = computed(() => (form.id ? costsResult.value?.productCosts.find((c) => c.menuItemId === form.id) ?? null : null));

function formatPrice(priceCents: number) {
  return priceCents.toLocaleString("es-CO", { style: "currency", currency: "COP", maximumFractionDigits: 0 });
}
</script>

<style scoped>
@media (max-width: 999px), (orientation: portrait) {
  .menu-admin[data-tab="productos"] .wide-aside,
  .menu-admin[data-tab="personalizaciones"] .wide-main { display: none; }
  /* La parte visible empieza arriba, sin el margen ni la raya que la separaban de la siguiente */
  .menu-admin .groups-admin { margin-top: 0; border-bottom: none; }
}

.menu-admin { margin-top: 32px; padding-top: 24px; border-top: 1px solid var(--border); }
.menu-admin .wide-main, .menu-admin .wide-aside { gap: 0; }
@media (min-width: 1000px) and (orientation: landscape) {
  .menu-admin .groups-admin { margin-top: 0; }
}

.categories-header { display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 8px 12px; margin-bottom: 10px; }
.category-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin-top: 8px; }
.category-name { font-weight: 600; }
.category-actions { display: flex; gap: 6px; flex-shrink: 0; }
.group-row { flex-direction: column; align-items: stretch; }
/* Editar y Borrar (o Si y No al confirmar) a medias; el aviso de borrar, a todo el ancho encima */
.group-row .category-actions { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; margin-top: 10px; }
.group-row .category-actions > span { grid-column: 1 / -1; }

.groups-admin { margin-top: 20px; padding-bottom: 20px; border-bottom: 1px solid var(--border); }
.group-dialog {
  width: min(560px, calc(100vw - 32px));
  max-height: calc(100vh - 32px);
  padding: 0;
  border: 1px solid var(--field-border);
  border-radius: 12px;
  background: var(--surface);
  color: var(--text);
}
.group-dialog::backdrop { background: rgba(0, 0, 0, 0.45); }
.group-form { display: flex; flex-direction: column; gap: 10px; padding: 18px 20px 20px; }
.dialog-head { display: flex; align-items: center; justify-content: space-between; }
.dialog-head h2 { margin: 0; }
.close { width: 40px; height: 40px; border: none; background: transparent; color: var(--text-muted); font-size: 26px; line-height: 1; cursor: pointer; }
/* Movil: el suplemento y "Hay"/"Quitar" bajan a una segunda fila */
@media (max-width: 480px) {
  .option-row { grid-template-columns: minmax(0, 1fr) auto auto; }
  .option-row > input[type="text"] { grid-column: 1 / -1; }
}
.option-row { display: grid; grid-template-columns: minmax(0, 1fr) 96px auto auto; gap: 8px; align-items: center; }
.option-row input[type="text"], .option-row input[type="number"] { min-width: 0; }
.option-out { text-decoration: line-through; }
.modifier-row { display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.modifier-row select { flex: 1; min-width: 180px; width: auto; }

/* Aire entre una categoria desplegada y la cabecera de la siguiente */
.category { margin-bottom: 12px; }
.categories-hint { margin: 0 0 4px; }
.inline-icon { vertical-align: -2px; }
.category-dialog { width: min(420px, calc(100vw - 32px)); }
/* Asa para arrastrar la categoria: touch-action none para que el dedo arrastre en vez de hacer scroll */
.drag-handle, .icon-button {
  display: inline-flex;
  align-items: center;
  justify-content: center;
  width: 36px;
  height: 36px;
  flex-shrink: 0;
  border: none;
  border-radius: 8px;
  background: transparent;
  color: var(--text-muted);
  cursor: pointer;
}
.drag-handle { cursor: grab; touch-action: none; }
.drag-handle:hover, .icon-button:hover { color: var(--text); background: var(--accent-soft); }
.drag-handle:focus-visible, .icon-button:focus-visible { outline: 2px solid var(--accent); outline-offset: 1px; }
.category.dragging :deep(.group-title) { background: var(--accent-soft); border-radius: 8px; }
.category.dragging .drag-handle { cursor: grabbing; color: var(--accent); }
:global(body:has(.menu-admin .category.dragging)) { cursor: grabbing; user-select: none; }
.item-row { display: flex; align-items: center; gap: 14px; margin-top: 10px; }
.item-row.unavailable { opacity: 0.55; }
.item-row.editing { border-color: var(--accent); opacity: 1; }
.price-label { display: flex; justify-content: space-between; gap: 8px; }
.history-link { font-size: 13px; color: var(--accent); }
.item-info { flex: 1; min-width: 0; }
.item-modifiers { display: flex; flex-wrap: wrap; gap: 6px; margin: 6px 0 0; }
.modifier-chip { padding: 2px 8px; border: 1px solid var(--field-border); border-radius: 999px; font-size: 12.5px; }
.combo-field { gap: 8px; }
.combo-slot { display: flex; flex-direction: column; gap: 6px; padding: 10px; border: 1px solid var(--border-strong); border-radius: 10px; }
.combo-slot-head { display: flex; align-items: center; gap: 8px; }
.combo-slot-head input[type="text"] { flex: 1; min-width: 0; }
.combo-fixed { flex: 1; }
.combo-qty { width: 64px; }
.combo-products { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; }
.combo-products select { flex: 1 1 200px; min-width: 0; }
.chip-remove { border: none; background: none; color: inherit; padding: 0 0 0 4px; font: inherit; cursor: pointer; }
.combo-summary { color: var(--accent); }
.only-combos { color: var(--accent); }
.tile-sizes { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; }
.tile-size {
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 8px;
  min-height: 44px;
  padding: 6px;
  border: 1px solid var(--border-strong);
  border-radius: 8px;
  background: transparent;
  color: var(--text);
  font: inherit;
  font-size: 13.5px;
  cursor: pointer;
}
.tile-size.active { border-color: var(--accent); background: var(--accent-soft); color: var(--on-accent-soft); font-weight: 600; }
/* Dibujo del tamaño: lo que ocupa en una cuadricula de 2 x 2 */
.tile-shape { flex: none; display: grid; grid-template-columns: 8px 8px; gap: 2px; }
.tile-shape i { height: 8px; border-radius: 2px; background: currentColor; opacity: 0.25; }
.tile-shape i:first-child, .tile-shape.ANCHO i:nth-child(2), .tile-shape.ALTO i:nth-child(3), .tile-shape.GRANDE i { opacity: 1; }
@media (max-width: 480px) { .tile-size { flex-direction: column; gap: 4px; font-size: 12.5px; } }
.featured-label { color: var(--accent); font-size: 13.5px; font-weight: 600; }
.feature-btn { padding-left: 12px; padding-right: 12px; }
.feature-btn.active { background: var(--accent); color: var(--bg); border-color: var(--accent); }
.feature-btn.active svg { fill: currentColor; }
.item-actions { display: flex; gap: 8px; flex-shrink: 0; }
/* Columna estrecha (movil): los botones de cada producto bajan a su propia fila, a mitades */
.menu-admin .wide-main { container-type: inline-size; }
@container (max-width: 520px) {
  .item-row { flex-wrap: wrap; }
  .item-actions { flex: 1 1 100%; display: grid; grid-auto-flow: column; grid-auto-columns: 1fr; align-items: center; }
  .item-actions > .muted { grid-column: 1 / -1; }
}
.thumb { width: 48px; height: 48px; object-fit: cover; border-radius: 8px; flex-shrink: 0; }
.item-row .thumb-empty { display: none; }
/* Tablet (y pantallas anchas): cada producto, una tarjeta con la foto arriba y los botones al pie */
@container (min-width: 521px) {
  .item-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(190px, 1fr)); gap: 12px; margin-top: 12px; }
  .item-row { flex-direction: column; align-items: stretch; gap: 0; margin-top: 0; padding: 0; overflow: hidden; }
  .item-row .thumb { width: 100%; height: auto; aspect-ratio: 3 / 2; border-radius: 0; }
  .item-row .thumb-empty { display: flex; }
  .item-modifiers .modifier-chip { border-radius: 10px; }
  .item-info { padding: 10px 12px 0; overflow-wrap: anywhere; }
  .item-info p { margin: 4px 0 0; }
  .item-description { display: -webkit-box; -webkit-box-orient: vertical; -webkit-line-clamp: 2; overflow: hidden; }
  .item-info .item-price { color: var(--text); font-weight: 600; font-variant-numeric: tabular-nums; }
  .item-actions { flex-wrap: wrap; align-items: center; gap: 6px; padding: 10px 12px 12px; }
  .item-actions > .button { flex: 1 1 auto; justify-content: center; text-align: center; padding-left: 10px; padding-right: 10px; }
  .item-actions > .muted { flex: 1 1 100%; }
  .item-actions > .feature-btn, .item-actions > .delete:has(.delete-text) { flex: 0 0 auto; }
  .delete-text { display: none; }
}
.photo-broken { color: var(--danger); font-size: 13.5px; font-weight: 600; }
.photo-warning { display: flex; align-items: flex-start; gap: 10px; margin-bottom: 10px; border-color: var(--danger); color: var(--text); }
.photo-warning svg { flex: none; margin-top: 2px; color: var(--danger); }
.photo-warning p { margin: 0; font-size: 14px; }
.link-button { padding: 0; border: none; background: none; color: var(--accent); font: inherit; text-decoration: underline; cursor: pointer; }

.item-form { display: flex; flex-direction: column; gap: 10px; }
.part-mods { margin: 0; padding-left: 18px; display: flex; flex-direction: column; gap: 4px; font-size: 14px; }
.part-mods-empty { margin: 0; font-size: 14px; }
.price-cost { display: flex; align-items: center; gap: 8px; flex-wrap: wrap; font-size: 13.5px; margin-top: 2px; }
.item-dialog { width: min(640px, calc(100vw - 32px)); }
.field { display: flex; flex-direction: column; gap: 4px; }
.item-top { display: grid; grid-template-columns: 150px minmax(0, 1fr); gap: 16px; align-items: start; }
.item-image { display: flex; flex-direction: column; gap: 8px; }
.item-fields { display: flex; flex-direction: column; gap: 10px; min-width: 0; }
.image-preview, .image-placeholder { width: 150px; height: 150px; border-radius: 10px; }
.image-preview { object-fit: cover; }
.image-main { position: relative; width: 150px; height: 150px; }
.image-main .image-preview { width: 100%; height: 100%; }
.image-remove { position: absolute; top: 6px; right: 6px; width: 32px; height: 32px; padding: 0; display: flex; align-items: center; justify-content: center; border: 1px solid var(--field-border); border-radius: 50%; background: var(--surface); color: var(--danger); cursor: pointer; }
.image-remove:hover { border-color: var(--danger); }
.image-placeholder { display: flex; align-items: center; justify-content: center; border: 1px dashed var(--field-border); color: var(--text-muted); }
.upload-button { position: relative; justify-content: center; text-align: center; cursor: pointer; padding: 8px 10px; font-size: 14px; }
.upload-button.disabled { opacity: 0.6; pointer-events: none; }
.image-url { width: 100%; min-width: 0; padding: 6px 8px; font-size: 13px; border-radius: 8px; border: 1px solid var(--field-border); }
.extra-images { display: flex; flex-wrap: wrap; gap: 6px; }
.extra-image { position: relative; width: 44px; height: 44px; }
.extra-image-pick { width: 100%; height: 100%; padding: 0; border: none; border-radius: 6px; overflow: hidden; background: var(--surface-alt); cursor: pointer; }
.extra-image-pick img { width: 100%; height: 100%; object-fit: cover; display: block; }
.extra-image-remove { position: absolute; top: -6px; right: -6px; width: 20px; height: 20px; padding: 0; display: flex; align-items: center; justify-content: center; border: 1px solid var(--field-border); border-radius: 50%; background: var(--surface); color: var(--text); cursor: pointer; }
.extra-image-add { position: relative; width: 44px; height: 44px; display: flex; align-items: center; justify-content: center; border: 1px dashed var(--field-border); border-radius: 6px; color: var(--text-muted); cursor: pointer; }
.extra-image-add:hover { border-color: var(--accent); color: var(--accent); }
.extra-image-add.disabled { opacity: 0.6; pointer-events: none; }
.visually-hidden { position: absolute; width: 1px; height: 1px; margin: -1px; overflow: hidden; clip: rect(0 0 0 0); white-space: nowrap; border: 0; }
.modifiers-details > summary { cursor: pointer; }
.modifiers-details[open] > summary { margin-bottom: 6px; }
/* Movil: la imagen encima, pequeña, con sus botones al lado */
@media (max-width: 520px) {
  .item-top { grid-template-columns: minmax(0, 1fr); }
  .item-image { display: grid; grid-template-columns: 96px minmax(0, 1fr); align-items: center; }
  .item-image > .image-main, .item-image > .image-placeholder { width: 96px; height: 96px; grid-row: span 3; }
  .extra-images { grid-column: 1 / -1; }
}
.field-inline { display: flex; align-items: center; gap: 8px; }
.form-actions { display: flex; gap: 8px; margin-top: 4px; }

select, textarea {
  width: 100%;
  padding: 10px 12px;
  border-radius: 8px;
  border: 1px solid var(--field-border);
  font-size: 15px;
  font-family: inherit;
}
</style>
